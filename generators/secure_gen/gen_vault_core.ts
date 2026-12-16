/**
 * Writes the vault's shared Elixir modules into the core app: the single-use token store, the
 * short-lived PASETO vault tokens, the AES-256-GCM cipher, the Encrypted Ecto type, the registry
 * of secure kinds, and their tests. Shared by every secure_gen entity.
 *
 * @module generators/secure_gen/gen_vault_core
 * @example
 * ```ts
 * import { gen_vault_core } from "@/generators/secure_gen/gen_vault_core";
 * await gen_vault_core(secureGenerator);
 * ```
 */
import { existsSync, readdirSync, readFileSync } from "fs";
import { join } from "@/utils/path";
import { generateFile, generateFileOnce } from "@/generators/index";
import type { AppData } from "@/readers/get_app_data";
import type { SecureGenerator } from "@/readers/secure_genfile";

const vaultDir = ({ LibDir, AppNameSnake }: AppData) => join(LibDir, "lib", AppNameSnake, "vault");
const vaultTestDir = ({ LibDir, AppNameSnake }: AppData) =>
  join(LibDir, "test", AppNameSnake, "vault");
const kindsDir = (appData: AppData) => join(vaultDir(appData), "kinds");

const token_store = ({ AppNameCamel }: AppData) => `defmodule ${AppNameCamel}.Vault.TokenStore do
  @moduledoc """
  The vault's short-lived state, one copy per cluster (a :global name): single-use token ids,
  per-user rate counters and step-up grants. Every node runs a Keeper that starts it again on
  another node if its node goes; failover drops this state, which only fails closed.

  ## Examples

      alias ${AppNameCamel}.Vault.TokenStore

      TokenStore.put_single_use(jti, 30)
      TokenStore.consume_single_use(jti)
      TokenStore.stash({:step_up_challenge, user_id}, challenge, 120)
      TokenStore.take({:step_up_challenge, user_id})
  """
  use GenServer

  @sweep_ms 60_000

  @doc "Records a token id that may be used once before it expires."
  def put_single_use(jti, ttl_seconds \\\\ 30), do: call({:put, {:jti, jti}, true, ttl_seconds})

  @doc "Consumes a token id: :ok the first time before it expires, an error after."
  def consume_single_use(jti) do
    case call({:take, {:jti, jti}}) do
      {:ok, true} -> :ok
      _ -> {:error, :already_used_or_expired}
    end
  end

  @doc "Counts one hit for key in a window of window_seconds; returns the count so far."
  def hit(key, window_seconds), do: call({:hit, key, window_seconds})

  @doc "Grants key until ttl_seconds from now (a step-up)."
  def grant(key, ttl_seconds), do: call({:put, {:grant, key}, true, ttl_seconds})

  @doc "Whether key holds a live grant."
  def granted?(key), do: call({:live?, {:grant, key}})

  @doc "Keeps value under key for ttl_seconds, replacing any earlier one."
  def stash(key, value, ttl_seconds), do: call({:put, {:stash, key}, value, ttl_seconds})

  @doc "Takes the value under key once: {:ok, value} while it is live, :error after."
  def take(key), do: call({:take, {:stash, key}})

  defp call(msg), do: GenServer.call({:global, __MODULE__}, msg)

  @impl true
  def init(_) do
    Process.send_after(self(), :sweep, @sweep_ms)
    {:ok, %{}}
  end

  @impl true
  def handle_call({:put, key, value, ttl}, _from, state),
    do: {:reply, :ok, Map.put(state, key, {value, now() + ttl})}

  def handle_call({:take, key}, _from, state) do
    {entry, rest} = Map.pop(state, key)
    {:reply, live(entry, &{:ok, &1}, :error), rest}
  end

  def handle_call({:live?, key}, _from, state), do: {:reply, live(state[key], fn _ -> true end, false), state}

  def handle_call({:hit, key, window}, _from, state) do
    bucket = {:hit, key, div(now(), window)}
    {count, exp} = Map.get(state, bucket, {0, now() + window})
    {:reply, count + 1, Map.put(state, bucket, {count + 1, exp})}
  end

  @impl true
  def handle_info(:sweep, state) do
    Process.send_after(self(), :sweep, @sweep_ms)
    {:noreply, Map.reject(state, fn {_key, {_value, exp}} -> exp <= now() end)}
  end

  defp live({value, exp}, yes, no), do: if(exp > now(), do: yes.(value), else: no)
  defp live(nil, _yes, no), do: no

  defp now, do: System.system_time(:second)

  defmodule Keeper do
    @moduledoc """
    Runs on every node: starts the cluster's TokenStore, or watches the one running.

    ## Examples

        # In the core app's application.ex children:
        ${AppNameCamel}.Vault.TokenStore.Keeper
    """
    use GenServer

    def start_link(_opts), do: GenServer.start_link(__MODULE__, [], name: __MODULE__)

    @impl true
    def init(_), do: {:ok, ensure()}

    @impl true
    def handle_info({:DOWN, _ref, :process, _pid, _reason}, _state), do: {:noreply, ensure()}

    defp ensure do
      store = ${AppNameCamel}.Vault.TokenStore

      pid =
        case GenServer.start(store, [], name: {:global, store}) do
          {:ok, pid} -> pid
          {:error, {:already_started, pid}} -> pid
        end

      Process.monitor(pid)
      pid
    end
  end
end
`;

const guard = ({ AppNameCamel, AppNameSnake }: AppData) => `defmodule ${AppNameCamel}.Vault.Guard do
  @moduledoc """
  Per-user limits, step-up and an audit line for every vault token mint and spend, so bulk reads
  are slow and visible. Logs ids and outcomes, never a value.

  Limits are {max, window_seconds} per action; override any in config:
      config :${AppNameSnake}, ${AppNameCamel}.Vault, limits: %{"reveal" => {10, 60}}, step_up_seconds: 300

  ## Examples

      alias ${AppNameCamel}.Vault.Guard

      Guard.check(user_id, "reveal")
      #=> :ok, or {:error, :rate_limited} past the limit

      Guard.grant_step_up(user_id, session_id)
      Guard.stepped_up?(user_id, session_id)
  """
  require Logger
  alias ${AppNameCamel}.Vault.TokenStore

  @limits %{
    "mint:reveal" => {20, 60},
    "mint:write" => {60, 60},
    "reveal" => {20, 60},
    "write" => {60, 60},
    "step_up" => {5, 300}
  }

  @doc """
  Counts a hit for user_id and action: :ok within the limit, {:error, :rate_limited} past it, which
  is logged. Windows are fixed, so a burst across a window boundary can reach twice the limit.
  """
  def check(user_id, action) do
    {max, window} = Map.get(limits(), action, {30, 60})

    if TokenStore.hit({user_id, action}, window) <= max do
      :ok
    else
      audit(:rate_limited, user: user_id, action: action)
      {:error, :rate_limited}
    end
  end

  @doc """
  Marks this user's session as recently re-authenticated: it may mint reveal tokens until the
  grant lapses. Another session of the same user (a stolen one, say) is not covered.
  """
  def grant_step_up(user_id, session_id) when is_binary(session_id),
    do: TokenStore.grant({:step_up, user_id, session_id}, config(:step_up_seconds, 300))

  @doc "Whether this user's session re-authenticated within the step-up window."
  def stepped_up?(user_id, session_id) when is_binary(session_id),
    do: TokenStore.granted?({:step_up, user_id, session_id})

  def stepped_up?(_user_id, _session_id), do: false

  @doc "Logs and emits [:vault, event] telemetry. meta holds ids and outcomes only, never a value."
  def audit(event, meta) do
    :telemetry.execute([:${AppNameSnake}, :vault, event], %{count: 1}, Map.new(meta))
    Logger.info(["vault ", to_string(event) | Enum.map(meta, fn {k, v} -> [" ", to_string(k), "=", to_string(v)] end)])
  end

  defp limits, do: Map.merge(@limits, config(:limits, %{}))

  defp config(key, default),
    do: :${AppNameSnake} |> Application.get_env(${AppNameCamel}.Vault, []) |> Keyword.get(key, default)
end
`;

const tokens = ({
  AppNameCamel,
  AppNameSnake,
}: AppData) => `defmodule ${AppNameCamel}.Vault.Tokens do
  @moduledoc """
  Single-use, 30 second PASETO v4.public vault tokens, scoped to one action ("reveal" or "write")
  on one field of one record of one secure kind, for the vault iframe only (aud "vault-iframe").

  The host app mints one for a signed-in user it has authorized; the vault iframe spends it at
  /vault_api. Signed with Ed25519 from its own seed (VAULT_TOKEN_SEED), apart from login tokens.
  Claims hold ids only, never a secret. Signatures use PASETO pre-authentication encoding (PAE):
  a count, then each piece with its length.

  ## Examples

      alias ${AppNameCamel}.Vault.Tokens

      token = Tokens.mint(user_id, kind, record_id, field, "reveal")
      Tokens.verify_and_consume(token, "reveal")
      #=> {:ok, claims} once, then {:error, :unauthorized}
  """
  alias ${AppNameCamel}.Vault.TokenStore

  @header "v4.public."
  @aud "vault-iframe"
  @actions ["reveal", "write"]

  @doc "Mints a token for one action on one field of one record."
  def mint(user_id, kind, record_id, field, action) when action in @actions do
    jti = Ecto.UUID.generate()

    claims = %{
      "sub" => to_string(user_id),
      "kind" => kind,
      "record_id" => to_string(record_id),
      "field" => field,
      "action" => action,
      "jti" => jti,
      "exp" => DateTime.utc_now() |> DateTime.add(ttl(), :second) |> DateTime.to_iso8601(),
      "aud" => @aud
    }

    :ok = TokenStore.put_single_use(jti, ttl())
    sign(Jason.encode!(claims))
  end

  @doc "Verifies a token for the expected action and consumes it: {:ok, claims} or {:error, :unauthorized}."
  def verify_and_consume(token, expected_action) do
    with {:ok, json} <- open(token),
         {:ok, claims} <- Jason.decode(json),
         @aud <- claims["aud"],
         ^expected_action <- claims["action"],
         :ok <- check_expiration(claims["exp"]),
         :ok <- TokenStore.consume_single_use(claims["jti"]) do
      {:ok, claims}
    else
      _ -> {:error, :unauthorized}
    end
  end

  def ttl, do: Keyword.get(config(), :token_ttl, 30)

  defp check_expiration(exp_iso) when is_binary(exp_iso) do
    with {:ok, exp, _} <- DateTime.from_iso8601(exp_iso),
         :gt <- DateTime.compare(exp, DateTime.utc_now()) do
      :ok
    else
      _ -> {:error, :expired}
    end
  end

  defp check_expiration(_exp), do: {:error, :expired}

  defp sign(message) do
    {_public, secret} = keypair()
    signature = :crypto.sign(:eddsa, :none, pae([@header, message, "", ""]), [secret, :ed25519])
    @header <> Base.url_encode64(message <> signature, padding: false)
  end

  defp open(@header <> body) do
    {public, _secret} = keypair()

    with false <- String.contains?(body, "."),
         {:ok, raw} when byte_size(raw) > 64 <- Base.url_decode64(body, padding: false),
         {message, signature} = split(raw),
         true <- :crypto.verify(:eddsa, :none, pae([@header, message, "", ""]), signature, [public, :ed25519]) do
      {:ok, message}
    else
      _ -> :error
    end
  end

  defp open(_token), do: :error

  defp split(raw), do: {binary_part(raw, 0, byte_size(raw) - 64), binary_part(raw, byte_size(raw), -64)}

  defp pae(pieces), do: Enum.reduce(pieces, le64(length(pieces)), &(&2 <> le64(byte_size(&1)) <> &1))
  defp le64(n), do: <<n::little-unsigned-64>>

  defp keypair, do: :crypto.generate_key(:eddsa, :ed25519, seed())

  defp seed do
    case config() |> Keyword.get(:token_seed) |> decode() do
      <<seed::binary-size(32)>> -> seed
      _ -> raise "Vault token seed must be 32 bytes in url-safe base64 (VAULT_TOKEN_SEED)"
    end
  end

  defp decode(nil), do: nil
  defp decode(value), do: Base.url_decode64!(value, padding: false)

  defp config, do: Application.get_env(:${AppNameSnake}, ${AppNameCamel}.Vault, [])
end
`;

const cipher = ({
  AppNameCamel,
  AppNameSnake,
}: AppData) => `defmodule ${AppNameCamel}.Vault.Cipher do
  @moduledoc """
  AES-256-GCM for secret values at rest: a random 12 byte IV per value, stored as
  version <> iv <> tag <> ciphertext. The key is VAULT_ENCRYPTION_KEY (32 bytes, url-safe base64).

  ## Examples

      alias ${AppNameCamel}.Vault.Cipher

      "s3cret" |> Cipher.encrypt() |> Cipher.decrypt()
      #=> {:ok, "s3cret"}
  """
  @aad "${AppNameSnake}_vault_v1"
  @version <<1>>

  @doc "Encrypts a string."
  def encrypt(plaintext) when is_binary(plaintext) do
    iv = :crypto.strong_rand_bytes(12)
    {ciphertext, tag} = :crypto.crypto_one_time_aead(:aes_256_gcm, key(), iv, plaintext, @aad, true)
    @version <> iv <> tag <> ciphertext
  end

  @doc "Decrypts what encrypt/1 wrote: {:ok, plaintext} or :error."
  def decrypt(<<1, iv::binary-size(12), tag::binary-size(16), ciphertext::binary>>) do
    case :crypto.crypto_one_time_aead(:aes_256_gcm, key(), iv, ciphertext, @aad, tag, false) do
      :error -> :error
      plaintext -> {:ok, plaintext}
    end
  end

  def decrypt(_value), do: :error

  defp key do
    case Application.get_env(:${AppNameSnake}, ${AppNameCamel}.Vault, []) |> Keyword.get(:encryption_key) do
      nil -> raise "Vault encryption key missing (VAULT_ENCRYPTION_KEY)"
      encoded -> decode_key(Base.url_decode64!(encoded, padding: false))
    end
  end

  defp decode_key(<<key::binary-size(32)>>), do: key
  defp decode_key(_key), do: raise("Vault encryption key must be 32 bytes in url-safe base64")
end
`;

const encrypted_type = ({ AppNameCamel }: AppData) => `defmodule ${AppNameCamel}.Vault.Encrypted do
  @moduledoc """
  An Ecto string that is stored encrypted (Vault.Cipher) and loaded decrypted.

  ## Examples

      # In a schema:
      field :token, ${AppNameCamel}.Vault.Encrypted, redact: true
  """
  use Ecto.Type
  alias ${AppNameCamel}.Vault.Cipher

  def type, do: :binary

  def cast(value) when is_binary(value), do: {:ok, value}
  def cast(_value), do: :error

  def dump(nil), do: {:ok, nil}
  def dump(value) when is_binary(value), do: {:ok, Cipher.encrypt(value)}
  def dump(_value), do: :error

  def load(nil), do: {:ok, nil}
  def load(value) when is_binary(value), do: Cipher.decrypt(value)
end
`;

/** [kind, context module] pairs from the generated kinds/ folder (each secure_gen entity writes one), plus this run's. */
const kinds = (appData: AppData, kind: string, module: string): [string, string][] => {
  const dir = kindsDir(appData),
    files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".ex")) : [],
    found = files.map((f): [string, string] => [
      f.slice(0, -3),
      readFileSync(join(dir, f), "utf8").match(/defmodule\s+([\w.]+)\s+do/)?.[1] || "",
    ]);
  return [...new Map([...found, [kind, module]])].filter(([_, m]) => m).sort();
};

/** The registry the vault IO controller looks a token's kind up in, so only generated kinds are reachable. */
const registry = (appData: AppData, kind: string, module: string) => {
  const { AppNameCamel } = appData,
    clauses = kinds(appData, kind, module)
      .map(([k, m]) => `  def context("${k}"), do: ${m}`)
      .join("\n");
  return `defmodule ${AppNameCamel}.Vault.Registry do
  @moduledoc """
  Secure kinds made by immutable -secure_gen, and their vault contexts. Regenerated each run. Only kinds listed here are reachable through the vault IO controller.

  ## Examples

      ${AppNameCamel}.Vault.Registry.context(kind)
      #=> the kind's vault context, or nil for a kind secure_gen did not make
  """

${clauses}
  def context(_kind), do: nil
end
`;
};

const tokens_test = ({ AppNameCamel }: AppData) => `defmodule ${AppNameCamel}.Vault.TokensTest do
  use ExUnit.Case, async: true
  alias ${AppNameCamel}.Vault.Tokens

  test "a token is spent once" do
    token = Tokens.mint("1", "kind", "rec", "field", "reveal")
    assert {:ok, %{"sub" => "1", "record_id" => "rec", "field" => "field"}} = Tokens.verify_and_consume(token, "reveal")
    assert {:error, :unauthorized} = Tokens.verify_and_consume(token, "reveal")
  end

  test "a token only grants its own action" do
    token = Tokens.mint("1", "kind", "rec", "field", "write")
    assert {:error, :unauthorized} = Tokens.verify_and_consume(token, "reveal")
  end

  test "a tampered token is refused" do
    token = Tokens.mint("1", "kind", "rec", "field", "reveal")
    assert {:error, :unauthorized} = Tokens.verify_and_consume(token <> "x", "reveal")
    assert {:error, :unauthorized} = Tokens.verify_and_consume("v4.local.abc", "reveal")
  end
end
`;

const cipher_test = ({ AppNameCamel }: AppData) => `defmodule ${AppNameCamel}.Vault.CipherTest do
  use ExUnit.Case, async: true
  alias ${AppNameCamel}.Vault.Cipher

  test "round trips and never stores the plaintext" do
    stored = Cipher.encrypt("s3cret")
    refute stored =~ "s3cret"
    assert {:ok, "s3cret"} = Cipher.decrypt(stored)
    refute Cipher.encrypt("s3cret") == stored
  end

  test "refuses a tampered value" do
    <<head::binary-size(29), last, rest::binary>> = Cipher.encrypt("s3cret")
    assert :error = Cipher.decrypt(head <> <<Bitwise.bxor(last, 1)>> <> rest)
  end
end
`;

const guard_test = ({ AppNameCamel }: AppData) => `defmodule ${AppNameCamel}.Vault.GuardTest do
  use ExUnit.Case, async: true

  alias ${AppNameCamel}.Vault.{Guard, TokenStore}

  defp user, do: "u#{System.unique_integer([:positive])}"

  test "limits each user per action" do
    uid = user()
    assert Enum.all?(1..20, fn _ -> Guard.check(uid, "reveal") == :ok end)
    assert {:error, :rate_limited} = Guard.check(uid, "reveal")
    assert :ok = Guard.check(user(), "reveal")
    assert :ok = Guard.check(uid, "write")
  end

  test "a step-up grant covers only the session that stepped up" do
    uid = user()
    refute Guard.stepped_up?(uid, "s1")
    Guard.grant_step_up(uid, "s1")
    assert Guard.stepped_up?(uid, "s1")
    refute Guard.stepped_up?(uid, "s2")
    refute Guard.stepped_up?(uid, nil)
    refute Guard.stepped_up?(user(), "s1")
  end

  test "a stashed value is taken once" do
    key = {:challenge, user()}
    TokenStore.stash(key, :value, 30)
    assert {:ok, :value} = TokenStore.take(key)
    assert :error = TokenStore.take(key)
  end
end
`;

const contextModule = ({ AppData, generate }: SecureGenerator) =>
  `${AppData.AppNameCamel}.${generate.context}`;

const gen_vault_core = async (generator: SecureGenerator) => {
  const { AppData, name } = generator,
    dir = vaultDir(AppData),
    testDir = vaultTestDir(AppData),
    caller = "gen_vault_core";
  return Promise.all([
    generateFileOnce({ dir, filename: "token_store.ex", content: token_store(AppData) }, caller),
    generateFileOnce({ dir, filename: "guard.ex", content: guard(AppData) }, caller),
    generateFileOnce({ dir, filename: "tokens.ex", content: tokens(AppData) }, caller),
    generateFileOnce({ dir, filename: "cipher.ex", content: cipher(AppData) }, caller),
    generateFileOnce({ dir, filename: "encrypted.ex", content: encrypted_type(AppData) }, caller),
    generateFile(
      {
        dir,
        filename: "registry.ex",
        content: registry(AppData, name.singleSnake, contextModule(generator)),
      },
      caller,
    ),
    generateFileOnce(
      { dir: testDir, filename: "tokens_test.exs", content: tokens_test(AppData) },
      caller,
    ),
    generateFileOnce(
      { dir: testDir, filename: "cipher_test.exs", content: cipher_test(AppData) },
      caller,
    ),
    generateFileOnce(
      { dir: testDir, filename: "guard_test.exs", content: guard_test(AppData) },
      caller,
    ),
  ]);
};

export { gen_vault_core, vaultDir, vaultTestDir, kindsDir, contextModule };
