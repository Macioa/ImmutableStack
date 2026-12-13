/**
 * Writes the sign-in lockout: repeated failed sign-ins per email and per IP lock both out for a while.
 *
 * @module generators/add_auth/add_auth_sign_in_lockout
 * @example
 * ```ts
 * import { add_auth_sign_in_lockout } from "@/generators/add_auth/add_auth_sign_in_lockout";
 * await add_auth_sign_in_lockout(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFile } from "..";
import { ApiAppData } from "../add_api";
import { migrationFilename } from "./add_auth_migration";

const add_auth_sign_in_lockout_context = async ({
  AuthLibDir,
  AppNameCamel,
  AppNameSnake,
  ApiNameCamel,
  ApiNameSnake,
}: ApiAppData) => {
  const dir = join(AuthLibDir, "accounts"),
    content = `defmodule ${ApiNameCamel}.Accounts.SignInLockout do
  @moduledoc """
  Locks out repeated failed sign-ins, per email and per IP. Password and second-factor
  failures both count. Settings come from \`config :${AppNameSnake}_${ApiNameSnake}, :sign_in_lockout\`
  (env SIGN_IN_LOCKOUT_ATTEMPTS, SIGN_IN_LOCKOUT_WINDOW_MINUTES, SIGN_IN_LOCKOUT_MINUTES);
  attempts: 0 turns it off.

  ## Examples

      keys = ${ApiNameCamel}.Accounts.SignInLockout.keys("ada@example.com", {127, 0, 0, 1})
      ${ApiNameCamel}.Accounts.SignInLockout.locked?(keys)
      ${ApiNameCamel}.Accounts.SignInLockout.failed(keys)
      ${ApiNameCamel}.Accounts.SignInLockout.succeeded(keys)

  Unknown emails are counted too, so a lock says nothing about whether an account exists.
  A key's count starts over once its window has passed or its lock has ended.
  """
  use Ecto.Schema

  import Ecto.Query

  alias ${AppNameCamel}.AuthRepo, as: Repo
  alias ${AppNameCamel}.Utils.RemoteIp

  @defaults [attempts: 10, window_minutes: 15, minutes: 15]

  @primary_key {:key, :string, autogenerate: false}
  schema "sign_in_locks" do
    field(:failures, :integer, default: 0)
    field(:window_started_at, :utc_datetime)
    field(:locked_until, :utc_datetime)
  end

  @doc "The lockout settings, defaults filled in."
  def settings,
    do: Keyword.merge(@defaults, Application.get_env(:${AppNameSnake}_${ApiNameSnake}, :sign_in_lockout, []))

  @doc "Whether lockout is on (attempts above 0)."
  def enabled?, do: settings()[:attempts] > 0

  @doc "The keys one sign-in counts against: its email and its IP."
  def keys(email, remote_ip),
    do:
      [
        "email:" <> String.downcase(to_string(email || "")),
        "ip:" <> RemoteIp.to_string(remote_ip)
      ]
      |> Enum.reject(&(&1 in ["email:", "ip:"]))

  @doc "Whether any key is locked right now."
  def locked?(keys) do
    now = now()

    enabled?() and
      Repo.exists?(from(l in __MODULE__, where: l.key in ^keys and l.locked_until > ^now))
  end

  @doc "Counts a failure against every key, locking a key that reaches the limit."
  def failed(keys) do
    settings = settings()

    case settings[:attempts] do
      0 -> :ok
      _ -> Enum.each(keys, &record_failure(&1, settings, now()))
    end
  end

  @doc "Clears the email's count after a full sign-in. The IP's count stays."
  def succeeded(keys) do
    emails = Enum.filter(keys, &String.starts_with?(&1, "email:"))
    Repo.delete_all(from(l in __MODULE__, where: l.key in ^emails))
    :ok
  end

  defp record_failure(key, settings, now) do
    since = DateTime.add(now, -settings[:window_minutes], :minute)
    until = DateTime.add(now, settings[:minutes], :minute)

    Repo.insert!(
      %__MODULE__{
        key: key,
        failures: 1,
        window_started_at: now,
        locked_until: first_lock(settings[:attempts], until)
      },
      conflict_target: :key,
      on_conflict: failure_update(settings[:attempts], since, now, until)
    )
  end

  defp first_lock(attempts, until) when attempts <= 1, do: until
  defp first_lock(_attempts, _until), do: nil

  defp failure_update(attempts, since, now, until),
    do:
      from(l in __MODULE__,
        update: [
          set: [
            failures:
              fragment(
                "CASE WHEN ? < ? OR ? <= ? THEN 1 ELSE ? + 1 END",
                l.window_started_at,
                ^since,
                l.locked_until,
                ^now,
                l.failures
              ),
            window_started_at:
              fragment(
                "CASE WHEN ? < ? OR ? <= ? THEN ? ELSE ? END",
                l.window_started_at,
                ^since,
                l.locked_until,
                ^now,
                ^now,
                l.window_started_at
              ),
            locked_until:
              fragment(
                "CASE WHEN (CASE WHEN ? < ? OR ? <= ? THEN 1 ELSE ? + 1 END) >= ? THEN ? WHEN ? < ? OR ? <= ? THEN NULL ELSE ? END",
                l.window_started_at,
                ^since,
                l.locked_until,
                ^now,
                l.failures,
                ^attempts,
                ^until,
                l.window_started_at,
                ^since,
                l.locked_until,
                ^now,
                l.locked_until
              )
          ]
        ]
      )

  defp now, do: DateTime.utc_now() |> DateTime.truncate(:second)
end
`;

  return generateFile(
    { dir, filename: "sign_in_lockout.ex", content },
    "add_auth_sign_in_lockout_context",
  );
};

const add_auth_sign_in_lockout_test = async ({
  AuthAppDir,
  AppNameCamel,
  AppNameSnake,
  ApiNameCamel,
  ApiNameSnake,
  AuthApp,
}: ApiAppData) => {
  const dir = join(AuthAppDir, `test/${AuthApp}`),
    content = `defmodule ${ApiNameCamel}.SignInLockoutTest do
  use ${ApiNameCamel}.ConnCase, async: false

  import ${ApiNameCamel}.AuthTestHelpers

  alias ${AppNameCamel}.AuthRepo, as: Repo
  alias ${ApiNameCamel}.Accounts.TwoFactor

  setup do
    :ok = Ecto.Adapters.SQL.Sandbox.checkout(Repo)
    ${ApiNameCamel}.IthibatiHelpers.claim_instance!()
    previous = Application.get_env(:${AppNameSnake}_${ApiNameSnake}, :sign_in_lockout)

    Application.put_env(:${AppNameSnake}_${ApiNameSnake}, :sign_in_lockout,
      attempts: 3,
      window_minutes: 15,
      minutes: 15
    )

    on_exit(fn -> Application.put_env(:${AppNameSnake}_${ApiNameSnake}, :sign_in_lockout, previous || []) end)
    {:ok, user: register("lock")}
  end

  test "locks the email after the limit, even with the right password", %{user: user} do
    for _ <- 1..3, do: assert(log_in(user.email, "wrong", {10, 0, 0, 1}).status == 401)
    assert log_in(user.email, password(), {10, 0, 0, 2}).status == 429
  end

  test "locks the IP across emails", %{user: user} do
    for n <- 1..3, do: log_in("nobody#{n}@example.com", "wrong", {10, 9, 9, 9})
    assert log_in(user.email, password(), {10, 9, 9, 9}).status == 429
    assert log_in(user.email, password(), {10, 9, 9, 8}).status == 200
  end

  test "a success clears the email count", %{user: user} do
    for _ <- 1..2, do: log_in(user.email, "wrong", {10, 0, 0, 1})
    assert log_in(user.email, password(), {10, 0, 0, 1}).status == 200
    for _ <- 1..2, do: log_in(user.email, "wrong", {10, 0, 0, 3})
    assert log_in(user.email, password(), {10, 0, 0, 4}).status == 200
  end

  test "an ended window or lock starts the count over", %{user: user} do
    for _ <- 1..3, do: log_in(user.email, "wrong", {10, 0, 0, 1})
    assert log_in(user.email, password(), {10, 0, 0, 5}).status == 429

    now = DateTime.utc_now() |> DateTime.truncate(:second)

    Repo.update_all(${ApiNameCamel}.Accounts.SignInLockout,
      set: [
        window_started_at: DateTime.add(now, -1, :hour),
        locked_until: DateTime.add(now, -1, :minute)
      ]
    )

    assert log_in(user.email, "wrong", {10, 0, 0, 6}).status == 401
    assert log_in(user.email, password(), {10, 0, 0, 7}).status == 200
  end

  test "attempts 0 turns lockout off", %{user: user} do
    Application.put_env(:${AppNameSnake}_${ApiNameSnake}, :sign_in_lockout, attempts: 0)
    for _ <- 1..5, do: log_in(user.email, "wrong")
    assert log_in(user.email, password()).status == 200
  end

  test "wrong second-factor codes count and lock the challenge", %{user: user} do
    {:ok, user} = TwoFactor.set_required(user, false)
    challenge = TwoFactor.challenge(user)

    code = fn c ->
      %{build_conn() | remote_ip: {10, 1, 1, 1}}
      |> post("/api/users/log_in/two_factor", %{challenge: challenge, method: "email", code: c})
    end

    for _ <- 1..3, do: assert(code.("000000").status == 401)
    assert code.("000000").status == 429
  end
end
`;

  return generateFile(
    { dir, filename: "sign_in_lockout_test.exs", content },
    "add_auth_sign_in_lockout_test",
  );
};

const add_auth_create_sign_in_locks = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
}: ApiAppData) => {
  const dir = join(AppDir, `${AppNameSnake}_auth_db/priv/auth_repo/migrations`),
    content = `defmodule ${AppNameCamel}.AuthRepo.Migrations.CreateSignInLocks do
  @moduledoc """
  Creates sign_in_locks: failed sign-in counts per key ("email:..." or "ip:..."), the
  window they count in, and when a lock ends.
  """
  use Ecto.Migration

  def change do
    create table(:sign_in_locks, primary_key: false) do
      add :key, :string, primary_key: true
      add :failures, :integer, null: false, default: 0
      add :window_started_at, :utc_datetime, null: false
      add :locked_until, :utc_datetime
    end
  end
end
`;

  return generateFile(
    { dir, filename: migrationFilename(dir, "create_sign_in_locks.exs"), content },
    "add_auth_create_sign_in_locks",
  );
};

/** Writes every file of this part of auth */
const add_auth_sign_in_lockout = (appData: ApiAppData) =>
  Promise.all([
    add_auth_sign_in_lockout_context(appData),
    add_auth_sign_in_lockout_test(appData),
    add_auth_create_sign_in_locks(appData),
  ]);

export {
  add_auth_sign_in_lockout,
  add_auth_sign_in_lockout_context,
  add_auth_sign_in_lockout_test,
  add_auth_create_sign_in_locks,
};
