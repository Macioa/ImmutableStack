/**
 * Writes account security: the Security settings panel, authenticator setup at sign-in, emailed codes per account and OAuth tokens encrypted at rest.
 *
 * @module generators/add_auth/add_auth_account_security
 * @example
 * ```ts
 * import { add_auth_account_security } from "@/generators/add_auth/add_auth_account_security";
 * await add_auth_account_security(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFile } from "..";
import { ApiAppData } from "../add_api";
import { migrationFilename } from "./add_auth_migration";

const add_auth_account_security_panel = async ({ LibDir }: ApiAppData) => {
  const dir = join(LibDir, "lib/typescript/components/auth/account"),
    content = `/**
 * Account modal panel, for admins and owners: the current account's security settings,
 * requiring two-factor and allowing emailed codes. Each covers the account and its
 * sub-accounts; one is locked when the server or an account above already decides it.
 *
 * @module components/auth/account/AccountSecurityPanel
 * @example
 * \`\`\`tsx
 * import { AccountSecurityPanel } from "@components/auth/account/AccountSecurityPanel";
 * <AccountSecurityPanel {...panelProps} />;
 * \`\`\`
 */
import React, { useEffect, useState } from "react";
import { Space, Switch, Typography } from "antd";
import { useSelector } from "react-redux";
import {
  getAccountSecurity,
  updateAccountSecurity,
  type AccountSecurity,
  type AccountSecuritySettings,
} from "../../../requests/Account";
import { selectCurrentAccount } from "../../../state/User";
import { PanelHeader, attempt, type PanelProps } from "./panel";

type Setting = keyof AccountSecuritySettings;

/** Whether a source above the account (the server, or the accounts above it) already decides a setting: require_2fa when it is on there, allow_email_codes when it is off there. */
const decidedAbove: Record<Setting, (source: AccountSecuritySettings) => boolean> = {
  require_2fa: (source) => source.require_2fa,
  allow_email_codes: (source) => !source.allow_email_codes,
};

/** Who already decides a setting above this account, or null when the account decides. */
const lockedBy = (settings: AccountSecurity, key: Setting) => {
  const decides = decidedAbove[key];
  switch (true) {
    case decides(settings.server):
      return "Set by the server for every account.";
    case decides(settings.inherited):
      return "Set by an account above this one.";
    default:
      return null;
  }
};

const rows: { key: Setting; label: string; help: string }[] = [
  {
    key: "require_2fa",
    label: "Require two-factor",
    help: "Everyone in this account and its sub-accounts signs in with a second factor.",
  },
  {
    key: "allow_email_codes",
    label: "Allow emailed codes",
    help: "Codes sent by email count as a second factor. Off, people use an authenticator app.",
  },
];

export const AccountSecurityPanel: React.FC<PanelProps> = ({ refresh }) => {
  const account = useSelector(selectCurrentAccount),
    id = account?.id,
    [settings, setSettings] = useState<AccountSecurity | null>(null),
    change = (key: Setting, value: boolean) =>
      id &&
      attempt(updateAccountSecurity(id, { [key]: value }))
        .then(setSettings)
        .then(refresh);

  useEffect(() => {
    if (id) attempt(getAccountSecurity(id)).then(setSettings);
  }, [id]);

  return (
    <>
      <PanelHeader title="Security settings">
        Settings for {account?.name || "this account"} and every account below it.
      </PanelHeader>
      {settings && (
        <Space direction="vertical" size="large">
          {rows.map(({ key, label, help }) => {
            const locked = lockedBy(settings, key);
            return (
              <Space key={key} align="start" data-testid={\`account-security-\${key}\`}>
                <Switch
                  aria-label={label}
                  checked={locked ? key === "require_2fa" : settings[key]}
                  disabled={!!locked || !settings.can_edit}
                  onChange={(value) => change(key, value)}
                />
                <div>
                  <Typography.Text strong>{label}</Typography.Text>
                  <Typography.Paragraph type="secondary">{locked || help}</Typography.Paragraph>
                </div>
              </Space>
            );
          })}
        </Space>
      )}
    </>
  );
};
`;

  return generateFile(
    { dir, filename: "AccountSecurityPanel.tsx", content },
    "add_auth_account_security_panel",
  );
};

const add_auth_account_security_panel_test = async ({ LibDir }: ApiAppData) => {
  const dir = join(LibDir, "lib/typescript/components/auth/account"),
    content = `import React, { useEffect } from "react";
import { useDispatch } from "react-redux";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fakeAuthServer, renderWithStore, security, stubBrowser } from "@test/fakeAuthServer";
import { setUserdata } from "../../../state/User";
import { AccountModal } from "./AccountModal";

const account = (overrides = {}) => ({
    id: "Acme",
    name: "Acme",
    parent_account_id: null,
    depth: 0,
    role: "owner",
    admin: true,
    inherited: false,
    ...overrides,
  }),
  settings = (overrides = {}) => ({
    data: {
      id: "Acme",
      require_2fa: false,
      allow_email_codes: true,
      inherited: { require_2fa: false, allow_email_codes: true },
      server: { require_2fa: false, allow_email_codes: true },
      can_edit: true,
      ...overrides,
    },
  }),
  SignedIn = ({ current, children }: React.PropsWithChildren<{ current: object }>) => {
    const dispatch = useDispatch();
    useEffect(() => {
      dispatch(
        setUserdata({
          id: "u1",
          email: "me@example.com",
          accounts: [current],
        } as any),
      );
    }, [dispatch, current]);
    return children;
  },
  open = (current: object) =>
    renderWithStore(
      <SignedIn current={current}>
        <AccountModal visible onCancel={() => null} />
      </SignedIn>,
    ),
  toggle = (name: string) => screen.findByRole("switch", { name });

beforeEach(() => {
  localStorage.clear();
  stubBrowser();
});

test("an admin turns on require two-factor and turns off emailed codes", async () => {
  const server = fakeAuthServer({
    "GET /users/security": () => security(),
    "GET /accounts/Acme/security": () => settings(),
    "PUT /accounts/Acme/security": (body) => settings(body),
  });
  open(account());
  await userEvent.click(await screen.findByRole("menuitem", { name: /Security settings/ }));

  await userEvent.click(await toggle("Require two-factor"));
  await userEvent.click(await toggle("Allow emailed codes"));

  await waitFor(() => expect(server.called("PUT /accounts/Acme/security")).toHaveLength(2));
  expect(server.called("PUT /accounts/Acme/security").map((c) => c.body)).toEqual([
    { require_2fa: true },
    { allow_email_codes: false },
  ]);
});

test("settings decided by the server or an account above are locked", async () => {
  fakeAuthServer({
    "GET /users/security": () => security(),
    "GET /accounts/Acme/security": () =>
      settings({
        server: { require_2fa: true, allow_email_codes: true },
        inherited: { require_2fa: false, allow_email_codes: false },
      }),
  });
  open(account());
  await userEvent.click(await screen.findByRole("menuitem", { name: /Security settings/ }));

  expect(await toggle("Require two-factor")).toBeDisabled();
  expect(await toggle("Require two-factor")).toBeChecked();
  expect(await toggle("Allow emailed codes")).not.toBeChecked();
  expect(screen.getByText("Set by the server for every account.")).toBeInTheDocument();
  expect(screen.getByText("Set by an account above this one.")).toBeInTheDocument();
});

test("a member who is not an admin has no Security settings", async () => {
  fakeAuthServer({ "GET /users/security": () => security() });
  open(account({ role: "member", admin: false }));
  await screen.findByRole("menuitem", { name: /Team/ });
  expect(screen.queryByRole("menuitem", { name: /Security settings/ })).toBeNull();
});
`;

  return generateFile(
    { dir, filename: "AccountSecurityPanel.test.tsx", content },
    "add_auth_account_security_panel_test",
  );
};

const add_auth_totp_setup_form = async ({ LibDir }: ApiAppData) => {
  const dir = join(LibDir, "lib/typescript/components/auth/login"),
    content = `/**
 * Sign-in modal view for an account that must use two-factor but has no method the app accepts
 * (emailed codes are off): scan a new authenticator secret and sign in with its first code.
 *
 * @module components/auth/login/TotpSetupForm
 * @example
 * \`\`\`tsx
 * import { TotpSetupForm } from "./login/TotpSetupForm";
 * <TotpSetupForm challenge={pending.challenge} onSignedIn={finish} onBack={back} />;
 * \`\`\`
 */
import React, { useEffect, useState } from "react";
import { Button, Form, Input, QRCode, Typography, message } from "antd";
import { useDispatch } from "react-redux";
import type { Dispatch } from "redux";
import { completeTotpSetup, newSignInTotp } from "../../../requests/Account";

export interface TotpSetupFormProps {
  challenge: string;
  onSignedIn: () => void;
  onBack: () => void;
}

export const TotpSetupForm: React.FC<TotpSetupFormProps> = ({ challenge, onSignedIn, onBack }) => {
  const dispatch = useDispatch<Dispatch>(),
    [totp, setTotp] = useState<{ secret: string; uri: string } | null>(null),
    [loading, setLoading] = useState(false),
    verify = ({ code }: { code: string }) => {
      if (!totp) return;
      setLoading(true);
      completeTotpSetup(challenge, totp.secret, code.trim(), dispatch)
        .then(onSignedIn)
        .catch((e) =>
          message.error(
            e.message === "invalid_challenge" ? "Sign-in expired, start again" : "Invalid code",
          ),
        )
        .finally(() => setLoading(false));
    };

  useEffect(() => {
    newSignInTotp(challenge)
      .then(setTotp)
      .catch((e) => message.error(e.message));
  }, [challenge]);

  return (
    <Form layout="vertical" onFinish={verify} autoComplete="off">
      <Typography.Paragraph>
        Two-factor is required for your account. Scan this code with an authenticator app, then
        enter the six digit code it shows.
      </Typography.Paragraph>
      {totp && (
        <Form.Item>
          <QRCode value={totp.uri} bgColor="#fff" color="#000" />
          <Typography.Text type="secondary" copyable={{ text: totp.secret }}>
            {totp.secret}
          </Typography.Text>
        </Form.Item>
      )}
      <Form.Item name="code" rules={[{ required: true, message: "Enter your code" }]}>
        <Input size="large" placeholder="123456" inputMode="numeric" maxLength={6} autoFocus />
      </Form.Item>
      <Button type="primary" htmlType="submit" block size="large" loading={loading}>
        Turn on and sign in
      </Button>
      <Button type="link" block onClick={onBack}>
        Back
      </Button>
    </Form>
  );
};
`;

  return generateFile({ dir, filename: "TotpSetupForm.tsx", content }, "add_auth_totp_setup_form");
};

const add_auth_encrypted = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
  ApiNameSnake,
}: ApiAppData) => {
  const dir = join(AppDir, `${AppNameSnake}_auth_db/lib/${AppNameSnake}/auth_repo`),
    content = `defmodule ${AppNameCamel}.AuthRepo.Encrypted do
  @moduledoc """
  Ecto type that stores a string encrypted with AES-256-GCM. Each value gets its own
  random IV; the stored bytes are \`"v1" <> iv <> tag <> ciphertext\`.

  ## Examples

      field(:access_token, ${AppNameCamel}.AuthRepo.Encrypted)

      ${AppNameCamel}.AuthRepo.Encrypted.encrypt("secret") |> ${AppNameCamel}.AuthRepo.Encrypted.decrypt()
      #=> {:ok, "secret"}

  The key is the base64 of 32 bytes in \`config :${AppNameSnake}_${ApiNameSnake}_db, :oauth_token_key\`
  (env OAUTH_TOKEN_KEY in prod). Dev and test fall back to a fixed local key.
  """
  use Ecto.Type

  @version "v1"
  @aad "${AppNameSnake}_${ApiNameSnake}.encrypted"
  @dev_key :crypto.hash(:sha256, "${AppNameSnake}_${ApiNameSnake} local oauth token key")

  def type, do: :binary

  def cast(value) when is_binary(value) or is_nil(value), do: {:ok, value}
  def cast(_value), do: :error

  def dump(nil), do: {:ok, nil}
  def dump(value) when is_binary(value), do: {:ok, encrypt(value)}
  def dump(_value), do: :error

  def load(nil), do: {:ok, nil}
  def load(value) when is_binary(value), do: decrypt(value)

  @doc "Encrypts a string with a fresh IV."
  def encrypt(plain) do
    iv = :crypto.strong_rand_bytes(12)

    {cipher, tag} =
      :crypto.crypto_one_time_aead(:aes_256_gcm, key(), iv, plain, @aad, 16, true)

    @version <> iv <> tag <> cipher
  end

  @doc "Decrypts bytes made by encrypt/1."
  def decrypt(<<@version, iv::binary-12, tag::binary-16, cipher::binary>>) do
    case :crypto.crypto_one_time_aead(:aes_256_gcm, key(), iv, cipher, @aad, tag, false) do
      :error -> :error
      plain -> {:ok, plain}
    end
  end

  def decrypt(_bytes), do: :error

  defp key do
    case Application.get_env(:${AppNameSnake}_${ApiNameSnake}_db, :oauth_token_key) do
      nil -> @dev_key
      encoded -> Base.decode64!(encoded)
    end
  end
end
`;

  return generateFile({ dir, filename: "encrypted.ex", content }, "add_auth_encrypted");
};

const add_auth_encrypt_oauth_tokens = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
}: ApiAppData) => {
  const dir = join(AppDir, `${AppNameSnake}_auth_db/priv/auth_repo/migrations`),
    content = `defmodule ${AppNameCamel}.AuthRepo.Migrations.EncryptOAuthTokens do
  @moduledoc """
  Stores oauth_tokens.access_token and refresh_token encrypted (${AppNameCamel}.AuthRepo.Encrypted):
  the columns become binary and rows already there are encrypted in place. SQLite cannot add
  NOT NULL to a column, so there the schema's validation alone keeps access_token set.
  """
  use Ecto.Migration

  alias ${AppNameCamel}.AuthRepo.Encrypted

  @columns ~w(access_token refresh_token)

  def up do
    alter table(:oauth_tokens) do
      add :access_token_enc, :binary
      add :refresh_token_enc, :binary
    end

    flush()

    repo().query!("SELECT id, access_token, refresh_token FROM oauth_tokens").rows
    |> Enum.each(fn [id, access, refresh] ->
      repo().query!(
        "UPDATE oauth_tokens SET access_token_enc = #{param(2)}, refresh_token_enc = #{param(3)} WHERE id = #{param(1)}",
        [id, Encrypted.encrypt(access), refresh && Encrypted.encrypt(refresh)]
      )
    end)

    Enum.each(@columns, &swap_column/1)
    require_access_token(repo().__adapter__())
  end

  def down, do: raise(Ecto.MigrationError, "encrypted OAuth tokens cannot be decrypted back")

  defp swap_column(column) do
    execute "ALTER TABLE oauth_tokens DROP COLUMN #{column}"
    execute "ALTER TABLE oauth_tokens RENAME COLUMN #{column}_enc TO #{column}"
  end

  defp require_access_token(Ecto.Adapters.Postgres),
    do: execute("ALTER TABLE oauth_tokens ALTER COLUMN access_token SET NOT NULL")

  defp require_access_token(_sqlite), do: :ok

  defp param(position) do
    case repo().__adapter__() do
      Ecto.Adapters.Postgres -> "$#{position}"
      _sqlite -> "?#{position}"
    end
  end
end
`;

  return generateFile(
    { dir, filename: migrationFilename(dir, "encrypt_oauth_tokens.exs"), content },
    "add_auth_encrypt_oauth_tokens",
  );
};

const add_auth_add_allow_email_codes_to_accounts = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
}: ApiAppData) => {
  const dir = join(AppDir, `${AppNameSnake}_auth_db/priv/auth_repo/migrations`),
    content = `defmodule ${AppNameCamel}.AuthRepo.Migrations.AddAllowEmailCodesToAccounts do
  @moduledoc """
  Adds accounts.allow_email_codes: false turns emailed sign-in codes off for the account
  and every account below it.
  """
  use Ecto.Migration

  def change do
    alter table(:accounts) do
      add :allow_email_codes, :boolean, null: false, default: true
    end
  end
end
`;

  return generateFile(
    { dir, filename: migrationFilename(dir, "add_allow_email_codes_to_accounts.exs"), content },
    "add_auth_add_allow_email_codes_to_accounts",
  );
};

const add_auth_oauth_token_encryption_test = async ({
  AuthAppDir,
  AppNameCamel,
  ApiNameCamel,
  AuthApp,
}: ApiAppData) => {
  const dir = join(AuthAppDir, `test/${AuthApp}`),
    content = `defmodule ${ApiNameCamel}.OAuthTokenEncryptionTest do
  use ${ApiNameCamel}.ConnCase, async: false

  import ${ApiNameCamel}.AuthTestHelpers
  import Ecto.Query

  alias ${AppNameCamel}.AuthRepo, as: Repo
  alias ${AppNameCamel}.AuthRepo.Encrypted
  alias ${ApiNameCamel}.Accounts.OAuthToken

  setup do
    :ok = Ecto.Adapters.SQL.Sandbox.checkout(Repo)
    ${ApiNameCamel}.IthibatiHelpers.claim_instance!()
    {:ok, user: register("oauth")}
  end

  test "round trip uses a fresh IV and rejects tampering" do
    a = Encrypted.encrypt("secret")
    assert Encrypted.decrypt(a) == {:ok, "secret"}
    refute a == Encrypted.encrypt("secret")
    assert Encrypted.decrypt(a <> "x") == :error
  end

  test "tokens are stored encrypted and load as plain text", %{user: user} do
    {:ok, token} =
      %OAuthToken{}
      |> OAuthToken.changeset(%{
        provider: "github",
        provider_user_id: "42",
        access_token: "gho_plain_access",
        refresh_token: "plain_refresh",
        user_id: user.id
      })
      |> Repo.insert()

    {access, refresh} =
      Repo.one!(
        from(t in "oauth_tokens",
          where: t.id == type(^token.id, :binary_id),
          select: {t.access_token, t.refresh_token}
        )
      )

    refute access =~ "gho_plain_access"
    refute refresh =~ "plain_refresh"

    assert %{access_token: "gho_plain_access", refresh_token: "plain_refresh"} =
             Repo.get!(OAuthToken, token.id)
  end
end
`;

  return generateFile(
    { dir, filename: "oauth_token_encryption_test.exs", content },
    "add_auth_oauth_token_encryption_test",
  );
};

const add_auth_email_codes_setting_test = async ({
  AuthAppDir,
  AppNameCamel,
  AppNameSnake,
  ApiNameCamel,
  AuthApp,
}: ApiAppData) => {
  const dir = join(AuthAppDir, `test/${AuthApp}`),
    content = `defmodule ${ApiNameCamel}.EmailCodesSettingTest do
  @moduledoc "ALLOW_EMAIL_CODES, accounts.allow_email_codes, and authenticator setup when nothing else is accepted."
  use ${ApiNameCamel}.ConnCase, async: false

  import ${ApiNameCamel}.AuthTestHelpers

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.{Account, TwoFactor, User}
  alias ${AppNameCamel}.AuthRepo, as: Repo

  setup do
    :ok = Ecto.Adapters.SQL.Sandbox.checkout(Repo)
    ${ApiNameCamel}.IthibatiHelpers.claim_instance!()

    on_exit(fn ->
      Application.put_env(:${AppNameSnake}, :require_2fa, false)
      Application.put_env(:${AppNameSnake}, :allow_email_codes, true)
    end)

    {:ok, user: "codes" |> register() |> confirmed()}
  end

  defp with_email_codes(user),
    do: user |> Ecto.Changeset.change(email_otp_enabled_at: DateTime.utc_now(:second), two_factor_enabled: true) |> Repo.update!()

  test "the app setting off drops email as a method and refuses to send setup codes", %{user: user} do
    user = with_email_codes(user)
    assert TwoFactor.methods(user) == ["email"]

    Application.put_env(:${AppNameSnake}, :allow_email_codes, false)
    assert TwoFactor.methods(user) == []
    assert %{"error" => "email_codes_off"} = user |> api() |> post("/api/users/security/email") |> json_response(422)
  end

  test "an account above turns email codes off for the accounts below", %{user: user} do
    user = with_email_codes(user)
    boss = Repo.get!(User, user.id)
    top = account(boss, nil, %{allow_email_codes: false})
    _mine = account(user, top)
    assert TwoFactor.methods(user) == []
    refute TwoFactor.email_codes_allowed?(user)
  end

  test "required two-factor with email codes off sets up an authenticator at sign-in", %{user: user} do
    Application.put_env(:${AppNameSnake}, :require_2fa, true)
    Application.put_env(:${AppNameSnake}, :allow_email_codes, false)

    %{"two_factor" => %{"challenge" => challenge, "methods" => [], "setup_required" => true}} =
      user.email |> log_in() |> json_response(200)

    %{"secret" => secret} =
      build_conn() |> post("/api/users/log_in/two_factor/totp", %{challenge: challenge}) |> json_response(200)

    code = secret |> Base.decode32!(padding: false) |> NimbleTOTP.verification_code()

    conn =
      post(build_conn(), "/api/users/log_in/two_factor", %{
        challenge: challenge,
        method: "totp_setup",
        secret: secret,
        code: code
      })

    assert %{"data" => _} = json_response(conn, 200)
    assert Repo.get!(User, user.id).totp_enabled_at
  end

  test "totp_setup is refused when the user already has a method", %{user: user} do
    user = with_email_codes(user)
    challenge = TwoFactor.challenge(user)

    assert build_conn() |> post("/api/users/log_in/two_factor/totp", %{challenge: challenge}) |> json_response(401)
  end

  test "GET and PUT /api/accounts/:id/security", %{user: user} do
    top = account(user)
    sub = account(user, top)

    assert %{"data" => %{"allow_email_codes" => false, "require_2fa" => true}} =
             user |> api() |> put("/api/accounts/#{top.id}/security", %{allow_email_codes: false, require_2fa: true}) |> json_response(200)

    assert %{"data" => %{"allow_email_codes" => true, "inherited" => %{"allow_email_codes" => false, "require_2fa" => true}, "can_edit" => true}} =
             user |> api() |> get("/api/accounts/#{sub.id}/security") |> json_response(200)

    other = register()
    assert other |> api() |> put("/api/accounts/#{top.id}/security", %{require_2fa: false}) |> json_response(403)
  end

  test "an admin who does not own the account can change its settings, a plain member cannot", %{user: user} do
    admin = register()
    member = register()
    top = account(user)
    {:ok, _} = Accounts.add_account_member(top, admin)
    {:ok, _} = Accounts.add_account_member(top, member)
    {:ok, _} = ${ApiNameCamel}.Accounts.Offers.make_admin(top, admin)

    assert {:ok, %Account{require_2fa: true}} = TwoFactor.set_account_security(admin, top, %{require_2fa: true})
    assert {:error, :forbidden} = TwoFactor.set_account_security(member, top, %{require_2fa: false})
  end

  test "REQUIRE_2FA in env overrides the config file" do
    System.put_env("REQUIRE_2FA", "true")
    on_exit(fn -> System.delete_env("REQUIRE_2FA") end)
    Config.Reader.read!("../../config/runtime.exs", env: :test)
    |> get_in([:${AppNameSnake}, :require_2fa])
    |> Kernel.==(true)
    |> assert()
  end
end
`;

  return generateFile(
    { dir, filename: "email_codes_setting_test.exs", content },
    "add_auth_email_codes_setting_test",
  );
};

/** Writes every file of this part of auth */
const add_auth_account_security = (appData: ApiAppData) =>
  Promise.all([
    add_auth_account_security_panel(appData),
    add_auth_account_security_panel_test(appData),
    add_auth_totp_setup_form(appData),
    add_auth_encrypted(appData),
    add_auth_encrypt_oauth_tokens(appData),
    add_auth_add_allow_email_codes_to_accounts(appData),
    add_auth_oauth_token_encryption_test(appData),
    add_auth_email_codes_setting_test(appData),
  ]);

export {
  add_auth_account_security,
  add_auth_account_security_panel,
  add_auth_account_security_panel_test,
  add_auth_totp_setup_form,
  add_auth_encrypted,
  add_auth_encrypt_oauth_tokens,
  add_auth_add_allow_email_codes_to_accounts,
  add_auth_oauth_token_encryption_test,
  add_auth_email_codes_setting_test,
};
