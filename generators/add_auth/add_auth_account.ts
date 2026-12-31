/**
 * Account page, two-factor (authenticator app, email codes), password reset and change.
 * Templates mirror a verified sample app; app names are interpolated.
 *
 * @module generators/add_auth/add_auth_account
 * @example
 * ```ts
 * import { add_auth_email_panel } from "@/generators/add_auth/add_auth_account";
 * add_auth_email_panel(apiAppData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { ApiAppData } from "../add_api";

const add_auth_login_modal_test = async ({ LibDir }: ApiAppData) =>
  generateFile(
    {
      dir: join(LibDir || "", "lib/typescript/components/auth"),
      filename: "LoginModal.test.tsx",
      content: `import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  fakeAuthServer,
  renderWithStore,
  signOut,
  stubBrowser,
} from "@test/fakeAuthServer";
import { UserMenu } from "../UserMenu";
import { LoginModal } from "./LoginModal";
import { RegisterModal } from "./RegisterModal";

beforeEach(stubBrowser);

const user = {
  id: "u1",
  email: "me@example.com",
  confirmed_at: null,
  access_tags: [],
  accounts: [],
};
const button = (name: string) => screen.getByRole("button", { name });

const signIn = async () => {
  renderWithStore(<LoginModal visible onCancel={() => null} />);
  await userEvent.type(screen.getByPlaceholderText("Email"), "me@example.com");
  await userEvent.type(
    screen.getByPlaceholderText("Password"),
    "a long password",
  );
  await userEvent.click(button("Sign In"));
};

test("a required second factor asks for a code before signing in", async () => {
  const server = fakeAuthServer({
      "POST /users/log_in": () => ({
        two_factor: { challenge: "c1", methods: ["totp", "email"] },
      }),
      "POST /users/log_in/two_factor/email": () => ({ status: "sent" }),
      "POST /users/log_in/two_factor": () => ({ data: user, token: "t1" }),
      "GET /users/settings": () => ({ data: user }),
    }),
    onCancel = vi.fn();
  renderWithStore(<LoginModal visible onCancel={onCancel} />);
  await userEvent.type(screen.getByPlaceholderText("Email"), "me@example.com");
  await userEvent.type(
    screen.getByPlaceholderText("Password"),
    "a long password",
  );
  await userEvent.click(button("Sign In"));

  expect(
    await screen.findByText("Two-factor verification"),
  ).toBeInTheDocument();
  await userEvent.click(screen.getByText("Email code"));
  await userEvent.click(button("Send code"));
  await userEvent.type(screen.getByPlaceholderText("123456"), "111222");
  await userEvent.click(button("Verify"));

  await waitFor(() => expect(onCancel).toHaveBeenCalled());
  expect(server.called("POST /users/log_in/two_factor/email")[0].body).toEqual({
    challenge: "c1",
  });
  expect(server.called("POST /users/log_in/two_factor")[0].body).toEqual({
    challenge: "c1",
    method: "email",
    code: "111222",
  });
});

test("without a second factor the password signs straight in", async () => {
  const server = fakeAuthServer({
    "POST /users/log_in": () => ({ data: user, token: "t1" }),
    "GET /users/settings": () => ({ data: user }),
  });
  await signIn();
  await waitFor(() =>
    expect(server.called("GET /users/settings")).toHaveLength(1),
  );
  expect(screen.queryByText("Two-factor verification")).not.toBeInTheDocument();
});

test("forgot password emails a reset link", async () => {
  const server = fakeAuthServer({
    "POST /users/reset_password": () => ({ status: "sent" }),
  });
  renderWithStore(<LoginModal visible onCancel={() => null} />);

  await userEvent.click(screen.getByText("Forgot password?"));
  await userEvent.type(screen.getByPlaceholderText("Email"), "me@example.com");
  await userEvent.click(button("Email me a reset link"));

  expect(await screen.findByText("Check your email")).toBeInTheDocument();
  expect(server.called("POST /users/reset_password")[0].body).toEqual({
    email: "me@example.com",
  });
});

test("recover account signs in with a recovery code", async () => {
  const server = fakeAuthServer({
      "POST /auth/recovery": () => ({ data: user, token: "t1" }),
    }),
    onCancel = vi.fn();
  renderWithStore(<LoginModal visible onCancel={onCancel} />);

  await userEvent.click(screen.getByText("Recover account"));
  /** A pasted code is cleaned up: case, dashes, and anything after the first code */
  await userEvent.type(
    screen.getByPlaceholderText(/e\\.g\\./),
    "AAAA-BBBB cccc-dddd",
  );
  await userEvent.click(button("Use code"));

  await waitFor(() => expect(onCancel).toHaveBeenCalled());
  expect(server.called("POST /auth/recovery")[0].body).toEqual({
    code: "aaaabbbb",
  });
});

test("password registration shows the recovery codes", async () => {
  fakeAuthServer({
    "POST /users/register": () => [
      201,
      { data: user, token: "t1", recovery_codes: ["aaaa-bbbb", "cccc-dddd"] },
    ],
    "GET /users/settings": () => ({ data: user }),
  });
  renderWithStore(<RegisterModal visible onCancel={() => null} />);

  await userEvent.type(screen.getByPlaceholderText("Email"), "me@example.com");
  await userEvent.type(
    screen.getByPlaceholderText("Password"),
    "a long password",
  );
  await userEvent.type(
    screen.getByPlaceholderText("Confirm Password"),
    "a long password",
  );
  await userEvent.click(button("Register"));

  expect(await screen.findByTestId("recovery-codes")).toHaveTextContent(
    "cccc-dddd",
  );
});

test("required two-factor with no accepted method sets up an authenticator to sign in", async () => {
  const server = fakeAuthServer({
      "POST /users/log_in": () => ({
        two_factor: { challenge: "c1", methods: [], setup_required: true },
      }),
      "POST /users/log_in/two_factor/totp": () => ({
        secret: "JBSWY3DPEHPK3PXP",
        uri: "otpauth://totp/x?secret=JBSWY3DPEHPK3PXP",
      }),
      "POST /users/log_in/two_factor": () => ({ data: user, token: "t1" }),
      "GET /users/settings": () => ({ data: user }),
    }),
    onCancel = vi.fn();
  renderWithStore(<LoginModal visible onCancel={onCancel} />);
  await userEvent.type(screen.getByPlaceholderText("Email"), "me@example.com");
  await userEvent.type(screen.getByPlaceholderText("Password"), "a long password");
  await userEvent.click(button("Sign In"));

  expect(await screen.findByText("JBSWY3DPEHPK3PXP")).toBeInTheDocument();
  await userEvent.type(screen.getByPlaceholderText("123456"), "123456");
  await userEvent.click(button("Turn on and sign in"));

  await waitFor(() => expect(onCancel).toHaveBeenCalled());
  expect(server.called("POST /users/log_in/two_factor")[0].body).toEqual({
    challenge: "c1",
    method: "totp_setup",
    secret: "JBSWY3DPEHPK3PXP",
    code: "123456",
  });
});

const refusal = {
  error: "This user is locked",
  locked: { reason: "Sent spam", locked_at: "2026-01-02T03:04:05Z", appeal: null, token: "lock1" },
};
const appealed = { id: "a1", message: "Not me", status: "open", decision_reason: null };

test("a locked login shows why and takes an appeal", async () => {
  const server = fakeAuthServer({
    "POST /users/log_in": () => [403, refusal],
    "POST /users/locked/appeal": () => [201, { data: appealed }],
  });
  await signIn();
  expect(await screen.findByText("Reason: Sent spam")).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Appeal"), "Not me");
  await userEvent.click(button("Send appeal"));
  expect(await screen.findByText("Your appeal is waiting for an admin")).toBeInTheDocument();
  expect(server.called("POST /users/locked/appeal")[0].body).toEqual({
    token: "lock1",
    message: "Not me",
  });
});

test("a lock shows after the second factor, and after a recovery code with its fresh batch", async () => {
  fakeAuthServer({
    "POST /users/log_in": () => ({ two_factor: { challenge: "c1", methods: ["totp"] } }),
    "POST /users/log_in/two_factor": () => [403, refusal],
    "POST /auth/recovery": () => [403, { ...refusal, recovery_codes: ["aaaa-bbbb"] }],
  });
  await signIn();
  await userEvent.type(await screen.findByPlaceholderText("123456"), "111222");
  await userEvent.click(button("Verify"));
  expect(await screen.findByText("Reason: Sent spam")).toBeInTheDocument();
  await userEvent.click(button("Back to sign in"));
  await userEvent.click(await screen.findByText("Recover account"));
  await userEvent.type(screen.getByPlaceholderText(/2do4/), "aaaa");
  await userEvent.click(button("Use code"));
  expect(await screen.findByText("Reason: Sent spam")).toBeInTheDocument();
  expect((await screen.findAllByText("aaaa-bbbb")).length).toBeGreaterThan(0);
});

test("a lock a provider's page came back with opens sign-in", async () => {
  window.history.replaceState({}, "", "/#locked=lock1");
  const server = fakeAuthServer({ "POST /users/locked": () => ({ data: refusal.locked }) });
  signOut();
  renderWithStore(<UserMenu />);
  expect(await screen.findByText("Reason: Sent spam", {}, { timeout: 10_000 })).toBeInTheDocument();
  expect(server.called("POST /users/locked")[0].body).toEqual({ token: "lock1" });
  expect(window.location.hash).toBe("");
});

test("a made-up lock in the address shows none of its text", async () => {
  const made = btoa(JSON.stringify({ locked: { ...refusal.locked, reason: "Call 555" } }));
  window.history.replaceState({}, "", \`/#locked=\${made}\`);
  fakeAuthServer({ "POST /users/locked": () => [422, { error: "invalid_token" }] });
  signOut();
  renderWithStore(<UserMenu />);
  expect(await screen.findByText(/That link is invalid or has expired/)).toBeInTheDocument();
  expect(screen.queryByTestId("locked-notice")).not.toBeInTheDocument();
  expect(screen.queryByText(/Call 555/)).not.toBeInTheDocument();
});
`,
    },
    "add_auth_login_modal_test",
  );

const add_auth_reset_password_modal = async ({ LibDir }: ApiAppData) =>
  generateFile(
    {
      dir: join(LibDir || "", "lib/typescript/components/auth"),
      filename: "ResetPasswordModal.tsx",
      content: `/**
 * Modal opened from the password reset link (?reset=<token>): sets the new password and signs in.
 *
 * @module components/auth/ResetPasswordModal
 * @example
 * \`\`\`tsx
 * import { ResetPasswordModal } from "@components/auth/ResetPasswordModal";
 * <ResetPasswordModal />;
 * \`\`\`
 */
import React from "react";
import { Button, Form, Input, message } from "antd";
import { LockOutlined } from "@ant-design/icons";
import { resetPassword } from "../../requests/Account";
import { AuthModal } from "./AuthModal";

export interface ResetPasswordModalProps {
  token: string | null;
  onDone: () => void;
  onCancel: () => void;
}

/** Opened by the ?reset=<token> link in the reset email. */
export const ResetPasswordModal: React.FC<ResetPasswordModalProps> = ({ token, onDone, onCancel }) => {
  const save = ({ password, password_confirmation }: { password: string; password_confirmation: string }) =>
    token &&
    resetPassword(token, password, password_confirmation)
      .then(() => {
        message.success("Password reset. Sign in with your new password.");
        onDone();
      })
      .catch((e) => message.error(e.message === "invalid_token" ? "This reset link has expired" : e.message));

  return (
    <AuthModal title="Choose a new password" visible={!!token} onCancel={onCancel}>
      <Form layout="vertical" onFinish={save} autoComplete="off">
        <Form.Item name="password" rules={[{ required: true }, { min: 12, message: "At least 12 characters" }]}>
          <Input.Password prefix={<LockOutlined />} placeholder="New password" size="large" />
        </Form.Item>
        <Form.Item
          name="password_confirmation"
          dependencies={["password"]}
          rules={[
            { required: true, message: "Please confirm your password!" },
            ({ getFieldValue }) => ({
              validator: (_, value) =>
                !value || value === getFieldValue("password")
                  ? Promise.resolve()
                  : Promise.reject(new Error("Passwords do not match!")),
            }),
          ]}
        >
          <Input.Password prefix={<LockOutlined />} placeholder="Confirm new password" size="large" />
        </Form.Item>
        <Button type="primary" htmlType="submit" block size="large">
          Reset password
        </Button>
      </Form>
    </AuthModal>
  );
};
`,
    },
    "add_auth_reset_password_modal",
  );

const add_auth_account_modal_test = async ({ AppNameCamel, AuthAccountUiDir }: ApiAppData) =>
  generateFile(
    {
      dir: AuthAccountUiDir,
      filename: "AccountModal.test.tsx",
      content: `import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  fakeAuthServer,
  renderWithStore,
  security,
  stubBrowser,
} from "@test/fakeAuthServer";
import { AccountModal } from "./AccountModal";

beforeEach(stubBrowser);

const open = async (section?: string | RegExp) => {
  renderWithStore(<AccountModal visible onCancel={() => null} />);
  await screen.findByTestId("account-panel-overview");
  if (section)
    await userEvent.click(screen.getByRole("menuitem", { name: section }));
};

const button = (name: RegExp | string) => screen.getByRole("button", { name });

test("the left navigation groups security and invitations", async () => {
  fakeAuthServer({ "GET /users/security": () => security() });
  await open();

  const [nav] = screen.getAllByRole("menu");
  [
    "Overview",
    "Password",
    "Two-factor",
    "Authenticator app",
    "Email codes",
    "Passkeys",
    "Recovery codes",
    "Sessions",
  ].forEach((name) => expect(within(nav).getByText(name)).toBeInTheDocument());

  await userEvent.click(within(nav).getByText("Invitations"));
  expect(within(nav).getByText("Manage invitations")).toBeInTheDocument();
});

test("recovery codes show the remaining count and a fresh batch once", async () => {
  const server = fakeAuthServer({
    "GET /users/security": () => security({ recovery_codes_remaining: 3 }),
    "POST /users/recovery_codes": () => ({
      recovery_codes: ["aaaa-bbbb", "cccc-dddd"],
    }),
  });
  await open("Recovery codes");

  expect(await screen.findByText("3")).toBeInTheDocument();
  await userEvent.click(button("Generate new recovery codes"));
  await userEvent.click(button("OK"));

  expect(await screen.findByTestId("recovery-codes")).toHaveTextContent(
    "aaaa-bbbb",
  );
  expect(server.called("POST /users/recovery_codes")).toHaveLength(1);
});

test("the two-factor toggle waits for a method, then turns the requirement on", async () => {
  fakeAuthServer({ "GET /users/security": () => security() });
  await open("Two-factor");
  await waitFor(() =>
    expect(screen.getByTestId("two-factor-toggle")).toBeDisabled(),
  );
});

test("toggling two-factor saves the requirement", async () => {
  const server = fakeAuthServer({
    "GET /users/security": () =>
      security({ methods: ["totp"], totp_enabled: true }),
    "PUT /users/security": ({ two_factor_enabled }) =>
      security({ methods: ["totp"], totp_enabled: true, two_factor_enabled }),
    }),
    toggle = () => screen.getByTestId("two-factor-toggle");
  await open("Two-factor");

  await waitFor(() => expect(toggle()).toBeEnabled());
  await userEvent.click(toggle());

  await waitFor(() => expect(toggle()).toBeChecked());
  expect(server.called("PUT /users/security")[0].body).toEqual({
    two_factor_enabled: true,
  });
});

test("an authenticator app is added with a verified code", async () => {
  const server = fakeAuthServer({
    "GET /users/security": () => security(),
    "POST /users/security/totp": () => ({
      secret: "JBSWY3DPEHPK3PXP",
      uri: "otpauth://totp/${AppNameCamel}:me",
    }),
    "PUT /users/security/totp": () =>
      security({ methods: ["totp"], totp_enabled: true }),
  });
  await open("Authenticator app");

  await userEvent.click(button("Set up authenticator app"));
  expect(await screen.findByTestId("totp-secret")).toHaveTextContent(
    "JBSWY3DPEHPK3PXP",
  );
  await userEvent.type(screen.getByPlaceholderText("123456"), "123456");
  await userEvent.click(button("Verify"));

  expect(
    await screen.findByText("Remove authenticator app"),
  ).toBeInTheDocument();
  expect(server.called("PUT /users/security/totp")[0].body).toEqual({
    secret: "JBSWY3DPEHPK3PXP",
    code: "123456",
  });
});

test("email codes are turned on with an emailed code", async () => {
  const server = fakeAuthServer({
    "GET /users/security": () => security(),
    "POST /users/security/email": () => ({ status: "sent" }),
    "PUT /users/security/email": () =>
      security({ methods: ["email"], email_otp_enabled: true }),
  });
  await open("Email codes");

  await userEvent.click(button("Send code"));
  await userEvent.type(await screen.findByPlaceholderText("123456"), "654321");
  await userEvent.click(button("Turn on"));

  expect(await screen.findByText("Turn off email codes")).toBeInTheDocument();
  expect(server.called("POST /users/security/email")).toHaveLength(1);
  expect(server.called("PUT /users/security/email")[0].body).toEqual({
    code: "654321",
  });
});

test("a password is changed with the current one", async () => {
  const server = fakeAuthServer({
    "GET /users/security": () => security(),
    "PUT /users/password": () => ({ status: "updated" }),
  });
  await open("Password");

  await userEvent.type(
    await screen.findByLabelText("Current password"),
    "old long password",
  );
  await userEvent.type(
    screen.getByLabelText("New password"),
    "new long password",
  );
  await userEvent.type(
    screen.getByLabelText("Confirm new password"),
    "new long password",
  );
  await userEvent.click(button("Change password"));

  await waitFor(() =>
    expect(server.called("PUT /users/password")[0]?.body).toEqual({
      current_password: "old long password",
      password: "new long password",
      password_confirmation: "new long password",
    }),
  );
});

test("require_2fa on the server locks two-factor on with email codes", async () => {
  fakeAuthServer({
    "GET /users/security": () =>
      security({
        required_by_server: true,
        two_factor_enabled: true,
        email_otp_enabled: true,
        methods: ["email"],
      }),
  });
  await open("Two-factor");

  expect(await screen.findByTestId("two-factor-toggle")).toBeDisabled();
  expect(screen.getByTestId("two-factor-toggle")).toBeChecked();
  expect(screen.getByText(/requires a second factor for every account/)).toBeInTheDocument();

  await userEvent.click(screen.getByRole("menuitem", { name: "Email codes" }));
  expect(await screen.findByText(/Required by this server/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Turn off/ })).toBeNull();
});

test("the email changes right away when the server does not require verification", async () => {
  const server = fakeAuthServer({
    "GET /users/security": () => security(),
    "POST /users/email": ({ email }) => ({ status: "changed", email }),
    "GET /users/settings": () => ({ data: { email: "new@example.com" } }),
  });
  await open(/Email$/);

  await userEvent.type(screen.getByPlaceholderText("you@example.com"), "new@example.com");
  await userEvent.click(button("Change email"));

  await waitFor(() => expect(server.called("POST /users/email")).toHaveLength(1));
  expect(server.called("POST /users/email")[0].body).toEqual({ email: "new@example.com" });
});

test("with require_2fa a new email is saved after its code is entered", async () => {
  const server = fakeAuthServer({
    "GET /users/security": () => security({ required_by_server: true }),
    "POST /users/email": ({ email }) => ({ status: "verify", email }),
    "PUT /users/email": ({ email }) => ({ status: "changed", email }),
    "GET /users/settings": () => ({ data: { email: "new@example.com" } }),
  });
  await open(/Email$/);

  await userEvent.type(screen.getByPlaceholderText("you@example.com"), "new@example.com");
  await userEvent.click(button("Send code"));
  await userEvent.type(await screen.findByTestId("email-change-code"), "123456");
  await userEvent.click(button("Verify and save"));

  await waitFor(() => expect(server.called("PUT /users/email")).toHaveLength(1));
  expect(server.called("PUT /users/email")[0].body).toEqual({
    email: "new@example.com",
    code: "123456",
  });
});

test("connected accounts lists each linked account, two from one provider too", async () => {
  const server = fakeAuthServer({
    "GET /users/security": () => security(),
    "GET /users/oauth": () => ({
      data: [
        { id: "a", provider: "github", provider_email: "work@x.com", inserted_at: "2026-11-01T00:00:00Z" },
        { id: "b", provider: "github", provider_email: "home@x.com", inserted_at: "2026-11-02T00:00:00Z" },
      ],
    }),
    "DELETE /users/oauth/a": () => ({ status: "removed" }),
  });
  await open(/Connected accounts$/);

  expect(await screen.findByText(/work@x.com/)).toBeInTheDocument();
  expect(screen.getByText(/home@x.com/)).toBeInTheDocument();

  await userEvent.click(screen.getAllByRole("button", { name: "Remove" })[0]);
  await userEvent.click(button("OK"));
  await waitFor(() => expect(server.called("DELETE /users/oauth/a")).toHaveLength(1));
});
`,
    },
    "add_auth_account_modal_test",
  );

const add_auth_account_modal = async ({ AuthAccountUiDir }: ApiAppData) =>
  generateFile(
    {
      dir: AuthAccountUiDir,
      filename: "AccountModal.tsx",
      content: `/**
 * The signed-in user's profile modal: a menu of panels for the overview, email, password,
 * two-factor, passkeys, recovery codes, sessions and connected accounts, notices of what admins
 * changed, an Account group with the accounts and sub-accounts, team and access, and invitations.
 * Access and the log only show to an admin of the current account.
 *
 * @module components/auth/account/AccountModal
 * @example
 * \`\`\`tsx
 * import { AccountModal } from "@components/auth/account/AccountModal";
 * <AccountModal visible={open} onCancel={() => setOpen(false)} />;
 * \`\`\`
 */
import React, { useEffect, useState } from "react";
import { ConfigProvider, Menu, Modal, message, type MenuProps } from "antd";
import {
  ApiOutlined,
  ApartmentOutlined,
  FileSearchOutlined,
  BellOutlined,
  KeyOutlined,
  MailOutlined,
  SafetyOutlined,
  TeamOutlined,
  UserAddOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { useSelector } from "react-redux";
import { selectCurrentAccount, selectUserdata } from "../../../state/User";
import { getSecurity, type Security } from "../../../requests/Account";
import { authTheme } from "../AuthModal";
import { OverviewPanel } from "./OverviewPanel";
import { EmailPanel } from "./EmailPanel";
import { ConnectedAccountsPanel } from "./ConnectedAccountsPanel";
import { PasswordPanel } from "./PasswordPanel";
import { TwoFactorPanel } from "./TwoFactorPanel";
import { AuthenticatorPanel } from "./AuthenticatorPanel";
import { EmailCodesPanel } from "./EmailCodesPanel";
import { PasskeysPanel } from "./PasskeysPanel";
import { RecoveryCodesPanel } from "./RecoveryCodesPanel";
import { SessionsPanel } from "./SessionsPanel";
import { AccountsPanel } from "./AccountsPanel";
import { TeamPanel } from "./TeamPanel";
import { AccessPanel } from "./AccessPanel";
import { AccountSecurityPanel } from "./AccountSecurityPanel";
import { InvitationsPanel } from "./InvitationsPanel";
import { NoticesPanel } from "./NoticesPanel";
import { AccountLogPanel } from "./AccountLogPanel";
import type { PanelProps } from "./panel";
import "./account.css";

type Section =
  | "overview"
  | "notices"
  | "account-log"
  | "email"
  | "connected-accounts"
  | "password"
  | "two-factor"
  | "authenticator"
  | "email-codes"
  | "passkeys"
  | "recovery-codes"
  | "sessions"
  | "accounts"
  | "team"
  | "access"
  | "account-security"
  | "invitations";

/** Groups expand in the left navigation; each leaf key opens one panel. Access, Security settings and the log are for admins. */
const navigation = (isAdmin: boolean): NonNullable<MenuProps["items"]> => [
  { key: "overview", icon: <UserOutlined />, label: "Overview" },
  { key: "notices", icon: <BellOutlined />, label: "Notices" },
  { key: "email", icon: <MailOutlined />, label: "Email" },
  {
    key: "connected-accounts",
    icon: <ApiOutlined />,
    label: "Connected accounts",
  },
  {
    key: "security",
    icon: <SafetyOutlined />,
    label: "Security",
    children: [
      { key: "password", label: "Password" },
      { key: "two-factor", label: "Two-factor" },
      { key: "authenticator", label: "Authenticator app" },
      { key: "email-codes", label: "Email codes" },
      { key: "passkeys", label: "Passkeys" },
      { key: "recovery-codes", label: "Recovery codes" },
      { key: "sessions", label: "Sessions" },
    ],
  },
  {
    key: "account",
    icon: <ApartmentOutlined />,
    label: "Account",
    children: [
      { key: "accounts", label: "Accounts" },
      { key: "team", icon: <TeamOutlined />, label: "Team" },
      ...(isAdmin
        ? [
            { key: "access", icon: <KeyOutlined />, label: "Access" },
            {
              key: "account-security",
              icon: <SafetyOutlined />,
              label: "Security settings",
            },
            { key: "account-log", icon: <FileSearchOutlined />, label: "Log and appeals" },
          ]
        : []),
    ],
  },
  {
    key: "people",
    icon: <UserAddOutlined />,
    label: "Invitations",
    children: [{ key: "invitations", label: "Manage invitations" }],
  },
];

/** Panels only an account admin sees; anyone else lands on Team. */
const adminOnly: Section[] = ["access", "account-security", "account-log"];

const panels: Record<Section, React.FC<PanelProps>> = {
  overview: OverviewPanel,
  notices: NoticesPanel,
  email: EmailPanel,
  "connected-accounts": ConnectedAccountsPanel,
  password: PasswordPanel,
  "two-factor": TwoFactorPanel,
  authenticator: AuthenticatorPanel,
  "email-codes": EmailCodesPanel,
  passkeys: PasskeysPanel,
  "recovery-codes": RecoveryCodesPanel,
  sessions: SessionsPanel,
  accounts: AccountsPanel,
  team: TeamPanel,
  access: AccessPanel,
  "account-security": AccountSecurityPanel,
  "account-log": AccountLogPanel,
  invitations: InvitationsPanel,
};

export interface AccountModalProps {
  visible: boolean;
  onCancel: () => void;
}

export const AccountModal: React.FC<AccountModalProps> = ({
  visible,
  onCancel,
}) => {
  const userdata = useSelector(selectUserdata),
    isAdmin = !!useSelector(selectCurrentAccount)?.admin,
    [chosen, setSection] = useState<Section>(
      () => (sessionStorage.getItem("immutable_profile_section") as Section | null) || "overview",
    ),
    section = adminOnly.includes(chosen) && !isAdmin ? "team" : chosen,
    [security, setSecurity] = useState<Security | null>(null),
    refresh = () =>
      getSecurity()
        .then(setSecurity)
        .catch((e) => message.error(e.message)),
    Panel = panels[section];

  useEffect(function openAskedSectionOnce() {
    sessionStorage.removeItem("immutable_profile_section");
  }, []);

  useEffect(() => {
    if (visible) refresh();
  }, [visible]);

  return (
    <ConfigProvider theme={authTheme}>
      <Modal
        title={<span className="auth-modal-title">Profile</span>}
        open={visible}
        onCancel={onCancel}
        footer={null}
        width={880}
        centered
        rootClassName="auth-modal account-modal"
        destroyOnHidden
      >
        <div className="account-layout">
          <Menu
            className="account-nav"
            mode="inline"
            items={navigation(isAdmin)}
            selectedKeys={[section]}
            defaultOpenKeys={["security", "account"]}
            onClick={({ key }) => setSection(key as Section)}
          />
          <section
            className="account-panel"
            data-testid={\`account-panel-\${section}\`}
          >
            <Panel
              email={userdata?.email || ""}
              security={security}
              setSecurity={setSecurity}
              refresh={refresh}
              go={(key) => setSection(key as Section)}
            />
          </section>
        </div>
      </Modal>
    </ConfigProvider>
  );
};
`,
    },
    "add_auth_account_modal",
  );

const add_auth_authenticator_panel = async ({ AuthAccountUiDir }: ApiAppData) =>
  generateFile(
    {
      dir: AuthAccountUiDir,
      filename: "AuthenticatorPanel.tsx",
      content: `/**
 * Account modal panel: sets up or removes an authenticator app (TOTP) as a second factor.
 *
 * @module components/auth/account/AuthenticatorPanel
 * @example
 * \`\`\`tsx
 * import { AuthenticatorPanel } from "@components/auth/account/AuthenticatorPanel";
 * <AuthenticatorPanel />;
 * \`\`\`
 */
import React, { useState } from "react";
import { Button, Input, Popconfirm, QRCode, Space, Tag, Typography, message } from "antd";
import { disableTotp, enableTotp, newTotpSecret } from "../../../requests/Account";
import { PanelHeader, attempt, type PanelProps } from "./panel";

type Pending = { secret: string; uri: string };

export const AuthenticatorPanel: React.FC<PanelProps> = ({ security, setSecurity }) => {
  const [pending, setPending] = useState<Pending | null>(null),
    [code, setCode] = useState(""),
    start = () => attempt(newTotpSecret()).then(setPending),
    verify = () =>
      pending &&
      attempt(enableTotp(pending.secret, code)).then((next) => {
        setSecurity(next);
        setPending(null);
        setCode("");
        message.success("Authenticator app added");
      });

  if (security?.totp_enabled)
    return (
      <>
        <PanelHeader title="Authenticator app">
          <Tag color="green">On</Tag> Codes from your app complete password sign-in.
        </PanelHeader>
        <Popconfirm
          title="Remove the authenticator app?"
          description="If it is your only method, two-factor is turned off."
          onConfirm={() => attempt(disableTotp()).then(setSecurity)}
        >
          <Button danger>Remove authenticator app</Button>
        </Popconfirm>
      </>
    );

  return (
    <>
      <PanelHeader title="Authenticator app">
        Scan the code with your authenticator app, then enter the six digit code it shows.
      </PanelHeader>
      {pending ? (
        <Space direction="vertical" size="middle">
          <QRCode value={pending.uri} bgColor="#fff" color="#000" />
          <Typography.Text copyable={{ text: pending.secret }} type="secondary" data-testid="totp-secret">
            Can't scan? Enter this key: <code>{pending.secret}</code>
          </Typography.Text>
          <Space.Compact>
            <Input
              placeholder="123456"
              inputMode="numeric"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.trim())}
              onPressEnter={verify}
            />
            <Button type="primary" onClick={verify} disabled={code.length !== 6}>
              Verify
            </Button>
          </Space.Compact>
        </Space>
      ) : (
        <Button type="primary" onClick={start}>
          Set up authenticator app
        </Button>
      )}
    </>
  );
};
`,
    },
    "add_auth_authenticator_panel",
  );

const add_auth_email_codes_panel = async ({ AuthAccountUiDir }: ApiAppData) =>
  generateFile(
    {
      dir: AuthAccountUiDir,
      filename: "EmailCodesPanel.tsx",
      content: `/**
 * Account modal panel: turns sign-in codes sent by email on or off as a second factor.
 *
 * @module components/auth/account/EmailCodesPanel
 * @example
 * \`\`\`tsx
 * import { EmailCodesPanel } from "@components/auth/account/EmailCodesPanel";
 * <EmailCodesPanel />;
 * \`\`\`
 */
import React, { useState } from "react";
import { Button, Input, Popconfirm, Space, Tag, message } from "antd";
import {
  disableEmailCodes,
  enableEmailCodes,
  sendEmailSetupCode,
} from "../../../requests/Account";
import { PanelHeader, attempt, type PanelProps } from "./panel";

export const EmailCodesPanel: React.FC<PanelProps> = ({
  email,
  security,
  setSecurity,
}) => {
  const [sent, setSent] = useState(false),
    [code, setCode] = useState(""),
    send = () =>
      attempt(sendEmailSetupCode()).then(() => {
        setSent(true);
        message.success(\`Code sent to \${email}\`);
      }),
    verify = () =>
      attempt(enableEmailCodes(code)).then((next) => {
        setSecurity(next);
        setSent(false);
        setCode("");
        message.success("Email codes turned on");
      });

  if (security?.email_codes_allowed === false)
    return (
      <PanelHeader title="Email codes">
        <Tag>Off</Tag> Emailed codes are turned off for your account. Use an authenticator app or a
        passkey instead.
      </PanelHeader>
    );

  /** require_2fa on the server or an account: email codes are on and cannot be turned off */
  if (security?.required_by_server || security?.required_by_account)
    return (
      <PanelHeader title="Email codes">
        <Tag color="green">On</Tag>{" "}
        {security?.required_by_server
          ? "Required by this server for every account."
          : "Required by your account."}{" "}
        A code is sent to {email} when you sign in with a password; you can use
        an authenticator app instead.
      </PanelHeader>
    );

  if (security?.email_otp_enabled)
    return (
      <>
        <PanelHeader title="Email codes">
          <Tag color="green">On</Tag> A code is sent to {email} when you sign in
          with a password.
        </PanelHeader>
        <Popconfirm
          title="Turn off email codes?"
          description="If it is your only method, two-factor is turned off."
          onConfirm={() => attempt(disableEmailCodes()).then(setSecurity)}
        >
          <Button danger>Turn off email codes</Button>
        </Popconfirm>
      </>
    );

  return (
    <>
      <PanelHeader title="Email codes">
        We'll send a code to {email} to confirm it reaches you.
      </PanelHeader>
      <Space direction="vertical">
        <Button type={sent ? "default" : "primary"} onClick={send}>
          {sent ? "Send another code" : "Send code"}
        </Button>
        {sent && (
          <Space.Compact>
            <Input
              placeholder="123456"
              inputMode="numeric"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.trim())}
              onPressEnter={verify}
            />
            <Button
              type="primary"
              onClick={verify}
              disabled={code.length !== 6}
            >
              Turn on
            </Button>
          </Space.Compact>
        )}
      </Space>
    </>
  );
};
`,
    },
    "add_auth_email_codes_panel",
  );

const add_auth_invitations_panel = async ({ AuthAccountUiDir }: ApiAppData) =>
  generateFile(
    {
      dir: AuthAccountUiDir,
      filename: "InvitationsPanel.tsx",
      content: `/**
 * Account modal panel: lists, sends and withdraws invitations to create an account.
 *
 * @module components/auth/account/InvitationsPanel
 * @example
 * \`\`\`tsx
 * import { InvitationsPanel } from "@components/auth/account/InvitationsPanel";
 * <InvitationsPanel />;
 * \`\`\`
 */
import React, { useEffect, useState } from "react";
import { Button, Form, Input, List, Typography } from "antd";
import {
  listInvitations,
  createInvitation,
  withdrawInvitation,
  inviteLink,
  type Invitation,
} from "../../../requests/Passkeys";
import { PanelHeader, attempt, type PanelProps } from "./panel";

/** Requires the "invitations" access tag; the server answers 403 otherwise. */
export const InvitationsPanel: React.FC<PanelProps> = () => {
  const [form] = Form.useForm(),
    [pending, setPending] = useState<Invitation[]>([]),
    [link, setLink] = useState<string>(""),
    refresh = () => attempt(listInvitations()).then(setPending),
    /** Leave email empty for an open invitation: the invitee picks their own. */
    invite = ({ email, note }: { email?: string; note?: string }) =>
      attempt(createInvitation({ ...(email ? { email } : {}), ...(note ? { note } : {}) })).then(
        (invitation) => {
          setLink(inviteLink(invitation.token!));
          form.resetFields();
          return refresh();
        },
      );

  useEffect(() => {
    refresh();
  }, []);

  return (
    <>
      <PanelHeader title="Invitations">Invite people to create an account.</PanelHeader>
      <Form form={form} layout="vertical" onFinish={invite}>
        <Form.Item name="email" label="Email (optional)">
          <Input placeholder="Leave empty to let the invitee choose" />
        </Form.Item>
        <Form.Item name="note" label="Note">
          <Input />
        </Form.Item>
        <Button type="primary" htmlType="submit">
          Create invitation
        </Button>
      </Form>
      {link && (
        <Typography.Paragraph copyable style={{ marginTop: 16 }} data-testid="invite-link">
          {link}
        </Typography.Paragraph>
      )}
      <List
        header="Pending"
        dataSource={pending}
        renderItem={(invitation) => (
          <List.Item
            actions={[
              <Button size="small" onClick={() => attempt(withdrawInvitation(invitation.id)).then(refresh)}>
                Withdraw
              </Button>,
            ]}
          >
            {invitation.email || invitation.note || "Open invitation"}
          </List.Item>
        )}
      />
    </>
  );
};
`,
    },
    "add_auth_invitations_panel",
  );

const add_auth_overview_panel = async ({ AuthAccountUiDir }: ApiAppData) =>
  generateFile(
    {
      dir: AuthAccountUiDir,
      filename: "OverviewPanel.tsx",
      content: `/**
 * Account modal panel: the user's email and when the account was created.
 *
 * @module components/auth/account/OverviewPanel
 * @example
 * \`\`\`tsx
 * import { OverviewPanel } from "@components/auth/account/OverviewPanel";
 * <OverviewPanel />;
 * \`\`\`
 */
import React from "react";
import { Descriptions, Tag } from "antd";
import { PanelHeader, type PanelProps } from "./panel";

const methodNames = { totp: "Authenticator app", email: "Email codes" };

export const OverviewPanel: React.FC<PanelProps> = ({
  email,
  security,
  go,
}) => (
  <>
    <PanelHeader title="Overview" />
    <Descriptions column={1} bordered size="small">
      <Descriptions.Item label="Email">
        <a onClick={() => go("email")}>{email}</a>
      </Descriptions.Item>
      <Descriptions.Item label="Password">
        <a onClick={() => go("password")}>
          {security?.has_password ? "Set" : "Not set"}
        </a>
      </Descriptions.Item>
      <Descriptions.Item label="Two-factor">
        <a onClick={() => go("two-factor")}>
          {security?.two_factor_enabled ? (
            <Tag color="green">Required</Tag>
          ) : (
            <Tag>Off</Tag>
          )}
        </a>
        {security?.methods.map((method) => (
          <Tag key={method}>{methodNames[method]}</Tag>
        ))}
      </Descriptions.Item>
      <Descriptions.Item label="Recovery codes">
        <a onClick={() => go("recovery-codes")}>
          {security?.recovery_codes_remaining ?? "–"} left
        </a>
      </Descriptions.Item>
    </Descriptions>
  </>
);
`,
    },
    "add_auth_overview_panel",
  );

const add_auth_passkeys_panel = async ({ AuthAccountUiDir }: ApiAppData) =>
  generateFile(
    {
      dir: AuthAccountUiDir,
      filename: "PasskeysPanel.tsx",
      content: `/**
 * Account modal panel: lists, adds, renames and removes the user's passkeys.
 *
 * @module components/auth/account/PasskeysPanel
 * @example
 * \`\`\`tsx
 * import { PasskeysPanel } from "@components/auth/account/PasskeysPanel";
 * <PasskeysPanel />;
 * \`\`\`
 */
import React, { useEffect, useState } from "react";
import { Button, List, Typography } from "antd";
import { addPasskey, deletePasskey, listPasskeys, renamePasskey, type Passkey } from "../../../requests/Passkeys";
import { PanelHeader, attempt, type PanelProps } from "./panel";

/** Lists the signed-in user's passkeys; add, rename and revoke them. */
export const PasskeysPanel: React.FC<PanelProps> = () => {
  const [keys, setKeys] = useState<Passkey[]>([]),
    refresh = () => attempt(listPasskeys()).then(setKeys),
    run = (action: Promise<unknown>) => attempt(action).then(refresh);

  useEffect(() => {
    refresh();
  }, []);

  return (
    <>
      <PanelHeader title="Passkeys">Sign in with your device's fingerprint, face or PIN. Click a name to rename it.</PanelHeader>
      <List
        dataSource={keys}
        locale={{ emptyText: "No passkeys yet" }}
        renderItem={(key) => (
          <List.Item
            actions={[
              <Button danger size="small" onClick={() => run(deletePasskey(key.id))}>
                Remove
              </Button>,
            ]}
          >
            <Typography.Text editable={{ onChange: (label) => run(renamePasskey(key.id, label)) }}>
              {key.label}
            </Typography.Text>
          </List.Item>
        )}
      />
      <Button type="primary" onClick={() => run(addPasskey(navigator.platform || "Passkey"))}>
        Add a passkey
      </Button>
    </>
  );
};
`,
    },
    "add_auth_passkeys_panel",
  );

const add_auth_password_panel = async ({ AuthAccountUiDir }: ApiAppData) =>
  generateFile(
    {
      dir: AuthAccountUiDir,
      filename: "PasswordPanel.tsx",
      content: `/**
 * Account modal panel: changes or sets the user's password.
 *
 * @module components/auth/account/PasswordPanel
 * @example
 * \`\`\`tsx
 * import { PasswordPanel } from "@components/auth/account/PasswordPanel";
 * <PasswordPanel />;
 * \`\`\`
 */
import React from "react";
import { Button, Divider, Form, Input, message } from "antd";
import { changePassword, requestPasswordReset } from "../../../requests/Account";
import { PanelHeader, attempt, type PanelProps } from "./panel";

type PasswordForm = { current_password?: string; password: string; password_confirmation: string };

/** Passkey-only accounts have no password yet, so they set one without the current password. */
export const PasswordPanel: React.FC<PanelProps> = ({ email, security, refresh }) => {
  const [form] = Form.useForm<PasswordForm>(),
    hasPassword = !!security?.has_password,
    save = (values: PasswordForm) =>
      attempt(changePassword(values)).then(() => {
        message.success(hasPassword ? "Password changed" : "Password set");
        form.resetFields();
        return refresh();
      }),
    sendReset = () =>
      attempt(requestPasswordReset(email)).then(() => message.success(\`Reset link sent to \${email}\`));

  return (
    <>
      <PanelHeader title={hasPassword ? "Change password" : "Set a password"}>
        {hasPassword
          ? "Changing your password keeps you signed in here."
          : "You sign in with passkeys. A password adds another way in."}
      </PanelHeader>
      <Form form={form} layout="vertical" onFinish={save} autoComplete="off">
        {hasPassword && (
          <Form.Item name="current_password" label="Current password" rules={[{ required: true }]}>
            <Input.Password autoComplete="current-password" />
          </Form.Item>
        )}
        <Form.Item name="password" label="New password" rules={[{ required: true }, { min: 12 }]}>
          <Input.Password autoComplete="new-password" />
        </Form.Item>
        <Form.Item
          name="password_confirmation"
          label="Confirm new password"
          dependencies={["password"]}
          rules={[
            { required: true },
            ({ getFieldValue }) => ({
              validator: (_, value) =>
                !value || value === getFieldValue("password")
                  ? Promise.resolve()
                  : Promise.reject(new Error("Passwords do not match")),
            }),
          ]}
        >
          <Input.Password autoComplete="new-password" />
        </Form.Item>
        <Button type="primary" htmlType="submit">
          {hasPassword ? "Change password" : "Set password"}
        </Button>
      </Form>
      <Divider />
      <PanelHeader title="Reset by email">Forgot your current password? We'll email you a reset link.</PanelHeader>
      <Button onClick={sendReset}>Email me a reset link</Button>
    </>
  );
};
`,
    },
    "add_auth_password_panel",
  );

const add_auth_recovery_codes_panel = async ({ AuthAccountUiDir }: ApiAppData) =>
  generateFile(
    {
      dir: AuthAccountUiDir,
      filename: "RecoveryCodesPanel.tsx",
      content: `/**
 * Account modal panel: shows how many recovery codes are left and issues a new batch.
 *
 * @module components/auth/account/RecoveryCodesPanel
 * @example
 * \`\`\`tsx
 * import { RecoveryCodesPanel } from "@components/auth/account/RecoveryCodesPanel";
 * <RecoveryCodesPanel />;
 * \`\`\`
 */
import React, { useState } from "react";
import { Button, Popconfirm, Statistic, Typography } from "antd";
import { regenerateRecoveryCodes } from "../../../requests/Passkeys";
import { RecoveryCodeList } from "../RecoveryCodes";
import { PanelHeader, attempt, type PanelProps } from "./panel";

/** Codes are only ever shown once, so a fresh batch is the only way to see codes again. */
export const RecoveryCodesPanel: React.FC<PanelProps> = ({
  security,
  refresh,
}) => {
  const [codes, setCodes] = useState<string[]>([]),
    regenerate = () =>
      attempt(regenerateRecoveryCodes()).then((fresh) => {
        setCodes(fresh);
        return refresh();
      });

  return (
    <>
      <PanelHeader title="Recovery codes">
        Each code signs you in once if you lose your passkeys and password. Keep
        them somewhere safe.
      </PanelHeader>
      <Statistic
        title="Codes left"
        value={security?.recovery_codes_remaining ?? 0}
      />
      {codes.length > 0 && (
        <section className="account-codes">
          <Typography.Text strong>
            Save these now. They won't be shown again.
          </Typography.Text>
          <RecoveryCodeList codes={codes} />
        </section>
      )}
      <Popconfirm
        title="Generate new recovery codes?"
        description="Your current codes stop working."
        onConfirm={regenerate}
      >
        <Button type="primary">Generate new recovery codes</Button>
      </Popconfirm>
    </>
  );
};
`,
    },
    "add_auth_recovery_codes_panel",
  );

const add_auth_sessions_panel = async ({ AuthAccountUiDir }: ApiAppData) =>
  generateFile(
    {
      dir: AuthAccountUiDir,
      filename: "SessionsPanel.tsx",
      content: `/**
 * Account modal panel: signs the user out of every other session.
 *
 * @module components/auth/account/SessionsPanel
 * @example
 * \`\`\`tsx
 * import { SessionsPanel } from "@components/auth/account/SessionsPanel";
 * <SessionsPanel />;
 * \`\`\`
 */
import React from "react";
import { Button, Popconfirm } from "antd";
import { useDispatch } from "react-redux";
import type { Dispatch } from "redux";
import { signOutEverywhere } from "../../../requests/Account";
import { logoutUser } from "../../../requests/User";
import { PanelHeader, attempt, type PanelProps } from "./panel";

export const SessionsPanel: React.FC<PanelProps> = () => {
  const dispatch = useDispatch<Dispatch>(),
    signOutAll = () =>
      attempt(signOutEverywhere()).then(() => logoutUser(dispatch).catch(() => null));

  return (
    <>
      <PanelHeader title="Sessions">
        Signed in somewhere you don't recognise? Sign out every device, including this one.
      </PanelHeader>
      <Popconfirm title="Sign out on every device?" onConfirm={signOutAll}>
        <Button danger>Sign out everywhere</Button>
      </Popconfirm>
    </>
  );
};
`,
    },
    "add_auth_sessions_panel",
  );

const add_auth_two_factor_panel = async ({ AuthAccountUiDir }: ApiAppData) =>
  generateFile(
    {
      dir: AuthAccountUiDir,
      filename: "TwoFactorPanel.tsx",
      content: `/**
 * Account modal panel: requires a second factor at sign-in and shows the methods set up.
 *
 * @module components/auth/account/TwoFactorPanel
 * @example
 * \`\`\`tsx
 * import { TwoFactorPanel } from "@components/auth/account/TwoFactorPanel";
 * <TwoFactorPanel />;
 * \`\`\`
 */
import React from "react";
import { Alert, Button, List, Switch, Tag, Typography } from "antd";
import { setTwoFactorRequired } from "../../../requests/Account";
import { PanelHeader, attempt, type PanelProps } from "./panel";

const methods = [
  {
    key: "authenticator",
    title: "Authenticator app",
    description:
      "Six digit codes from an app such as 1Password, Authy or Google Authenticator.",
    enabled: (s: PanelProps["security"]) => !!s?.totp_enabled,
  },
  {
    key: "email-codes",
    title: "Email codes",
    description:
      "A code sent to your email each time you sign in with a password.",
    enabled: (s: PanelProps["security"]) => !!s?.email_otp_enabled,
    available: (s: PanelProps["security"]) => s?.email_available !== false,
  },
];

export const TwoFactorPanel: React.FC<PanelProps> = ({
  security,
  setSecurity,
  go,
}) => {
  const noMethods = !security?.methods.length,
    locked = !!security?.required_by_server || !!security?.required_by_account;

  return (
    <>
      <PanelHeader title="Two-factor authentication">
        When required, signing in with a password also asks for a code. Passkeys
        and recovery codes already count as a second factor.
      </PanelHeader>
      <div className="account-toggle">
        <Switch
          checked={!!security?.two_factor_enabled}
          disabled={noMethods || locked}
          onChange={(enabled) =>
            attempt(setTwoFactorRequired(enabled)).then(setSecurity)
          }
          data-testid="two-factor-toggle"
        />
        <Typography.Text strong>
          Require a second factor at password sign-in
        </Typography.Text>
      </div>
      {locked && (
        <Alert
          type="info"
          showIcon
          message={\`\${security?.required_by_server ? "This server requires a second factor for every account" : "Your account requires a second factor"}. Email codes are on; you can use an authenticator app instead.\`}
        />
      )}
      {noMethods && !locked && (
        <Alert
          type="info"
          showIcon
          message="Set up a method below before turning this on."
        />
      )}
      <List
        header="Methods"
        dataSource={methods.filter(
          (method) => method.available?.(security) ?? true,
        )}
        renderItem={(method) => (
          <List.Item
            actions={[
              <Button size="small" onClick={() => go(method.key)}>
                {method.enabled(security) ? "Manage" : "Set up"}
              </Button>,
            ]}
          >
            <List.Item.Meta
              title={
                <>
                  {method.title}{" "}
                  {method.enabled(security) ? (
                    <Tag color="green">On</Tag>
                  ) : (
                    <Tag>Off</Tag>
                  )}
                </>
              }
              description={method.description}
            />
          </List.Item>
        )}
      />
    </>
  );
};
`,
    },
    "add_auth_two_factor_panel",
  );

const add_auth_account_styles = async ({ AuthAccountUiDir }: ApiAppData) =>
  generateFile(
    {
      dir: AuthAccountUiDir,
      filename: "account.css",
      content: `.account-modal .ant-modal-body {
  padding: 0;
}

.account-layout {
  display: flex;
  min-height: 460px;
}

.account-nav.ant-menu-inline {
  width: 220px;
  flex-shrink: 0;
  background: transparent;
  border-inline-end: 1px solid var(--imm-line) !important;
}

.account-panel {
  flex: 1;
  min-width: 0;
  padding: 8px 8px 8px 28px;
}

.account-sub-switch {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-left: 12px;
}

.account-panel-header {
  margin-bottom: 16px;
}

.account-toggle {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  margin-bottom: 16px;
}

.account-connect {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 20px;
}

.account-codes {
  margin: 16px 0;
  padding: 16px 18px 4px;
  border: var(--imm-line-width) var(--imm-border-style) var(--imm-line);
  border-radius: var(--imm-radius);
  background: var(--imm-surface-sunken);
}

.account-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 16px;
}

.list-boxes {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 16px;
}

.list-box {
  height: 240px;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
  border: var(--imm-line-width) var(--imm-border-style) var(--imm-line-strong);
  border-radius: var(--imm-radius);
  background: var(--imm-surface-sunken);
}

.list-box-row {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px;
  cursor: pointer;
  border-bottom: var(--imm-line-width) var(--imm-border-style) var(--imm-line);
}

.list-box-row.selected {
  background: var(--imm-navy);
  outline: 1px solid var(--imm-line-strong);
}

.list-box-empty {
  padding: 6px 10px;
  opacity: 0.6;
}

.list-box-note {
  font-size: 12px;
  opacity: 0.6;
}

.list-box-buttons,
.list-box-reach {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}

.list-box-wide {
  grid-column: 1 / -1;
}

.member-access-list {
  margin-bottom: 12px !important;
  margin: 0;
  padding: 0;
  list-style: none;
}

.member-access-list li {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  padding: 2px 0;
}

.add-picker {
  display: flex;
  gap: 8px;
}

.add-picker-select {
  min-width: 180px;
}

@media (max-width: 640px) {
  .account-layout {
    flex-direction: column;
    min-height: 0;
  }

  .account-nav.ant-menu-inline {
    width: 100%;
    border-inline-end: none !important;
    border-bottom: var(--imm-line-width) var(--imm-border-style) var(--imm-line);
  }

  .account-panel {
    padding: 16px 0 0;
  }
}

.row-between {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

.account-search {
  max-width: 240px;
}

.account-table-current > td {
  background: var(--imm-navy) !important;
}

.account-table .ant-table-tbody > tr > td.account-tree-cell {
  position: relative;
  padding-left: calc(var(--indent) + 8px) !important;
  background-clip: padding-box;
  border-bottom-color: transparent;
}

.account-table .ant-table-tbody > tr > td.account-tree-cell::before {
  content: "";
  position: absolute;
  inset: 0 0 0 var(--indent);
  z-index: -1;
  background: inherit;
}

.account-table .ant-table-tbody > tr > td.account-tree-cell::after {
  content: "";
  position: absolute;
  right: 0;
  bottom: 0;
  left: var(--indent);
  border-bottom: var(--imm-line-width) var(--imm-border-style) var(--imm-line);
}

.account-tree-line {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 20px;
  margin-left: 8px;
  pointer-events: none;
}

.account-tree-line.pipe::before,
.account-tree-line.tee::before,
.account-tree-line.elbow::before {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  border-left: var(--imm-line-width) var(--imm-border-style) var(--imm-line-strong);
}

.account-tree-line.elbow::before {
  bottom: 50%;
}

.account-tree-line.tee::after,
.account-tree-line.elbow::after {
  content: "";
  position: absolute;
  top: 50%;
  left: 0;
  width: 12px;
  border-top: var(--imm-line-width) var(--imm-border-style) var(--imm-line-strong);
}

.account-current-tag {
  margin-left: 8px;
}

.account-row-actions {
  display: inline-flex;
  gap: 6px;
}

.team-group-name {
  display: flex;
  gap: 10px;
  align-items: baseline;
  margin: 18px 0 4px;
  padding: 6px 12px;
  border-radius: var(--imm-radius);
  background: color-mix(in srgb, var(--imm-info) 28%, transparent);
  border-left: calc(var(--imm-line-width) * 2) var(--imm-border-style) var(--imm-info);
  font-weight: 600;
}

.team-group-note {
  font-size: 12px;
  font-weight: 400;
  opacity: 0.65;
}

.team-you {
  margin: 0 6px;
  font-size: 11px;
  color: var(--imm-highlight);
}

.access-editing {
  display: flex;
  gap: 10px;
  align-items: baseline;
  margin-bottom: 14px;
  padding: 8px 12px;
  border-radius: var(--imm-radius);
  background: color-mix(in srgb, var(--imm-info) 28%, transparent);
  border-left: calc(var(--imm-line-width) * 2) var(--imm-border-style) var(--imm-info);
  font-size: 16px;
  font-weight: 600;
}

.access-editing-name {
  white-space: nowrap;
}

.team-split {
  display: grid;
  grid-template-columns: 200px minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}

.team-tree {
  height: auto;
  min-height: 160px;
  max-height: 320px;
}

.team-member {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
  min-width: 0;
  overflow-wrap: anywhere;
}

.team-members .ant-list-item-action {
  margin-inline-start: 12px;
}

.team-split .ant-form-inline {
  flex-wrap: nowrap;
  margin-top: 12px;
}

.team-split .ant-form-inline .ant-form-item {
  flex: 1;
  min-width: 0;
  max-width: 280px;
}

.team-from {
  margin-left: auto;
  opacity: 0.8;
}

@media (max-width: 860px) {
  .team-split {
    grid-template-columns: minmax(0, 1fr);
  }

  .team-tree {
    min-height: 0;
  }
}

.team-members,
.account-table .ant-table-body {
  max-height: 320px;
  overflow-y: auto;
}

.member-access-list {
  max-height: 280px;
  overflow-y: auto;
}

.admin-changes {
  margin-bottom: 24px;
}

.admin-change {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  overflow-wrap: anywhere;
}

.appeal-form {
  margin-top: 12px;
}
`,
    },
    "add_auth_account_styles",
  );

const add_auth_panel = async ({ AuthAccountUiDir }: ApiAppData) =>
  generateFile(
    {
      dir: AuthAccountUiDir,
      filename: "panel.tsx",
      content: `/**
 * Shared pieces of the account panels: the panel header, when something happened, and attempt,
 * which runs a request and shows its error.
 *
 * @module components/auth/account/panel
 * @example
 * \`\`\`tsx
 * import { PanelHeader, attempt } from "./panel";
 * <PanelHeader title="Email">Change your email.</PanelHeader>;
 * const saved = await attempt(changePassword(form));
 * \`\`\`
 */
import React from "react";
import { Typography, message } from "antd";
import type { Security } from "../../../requests/Account";

/** Every account panel shares the security status loaded by the modal. */
export type PanelProps = {
  email: string;
  security: Security | null;
  setSecurity: (security: Security) => void;
  refresh: () => Promise<unknown>;
  go: (section: string) => void;
};

export const PanelHeader: React.FC<{ title: string; children?: React.ReactNode }> = ({ title, children }) => (
  <header className="account-panel-header">
    <Typography.Title level={4}>{title}</Typography.Title>
    {children && <Typography.Paragraph type="secondary">{children}</Typography.Paragraph>}
  </header>
);

/** A server timestamp as a local date and time. */
export const when = (at: string) =>
  new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Runs a request, reports failures, and passes the result through. */
export const attempt = <T,>(request: Promise<T>) =>
  request.catch((e: Error) => {
    message.error(e.message);
    throw e;
  });
`,
    },
    "add_auth_panel",
  );

const add_auth_forgot_password_form = async ({ LibDir }: ApiAppData) =>
  generateFile(
    {
      dir: join(LibDir || "", "lib/typescript/components/auth/login"),
      filename: "ForgotPasswordForm.tsx",
      content: `/**
 * Sign-in modal view that emails a password reset link.
 *
 * @module components/auth/login/ForgotPasswordForm
 * @example
 * \`\`\`tsx
 * import { ForgotPasswordForm } from "./login/ForgotPasswordForm";
 * <ForgotPasswordForm onBack={back} />;
 * \`\`\`
 */
import React, { useState } from "react";
import { Alert, Button, Form, Input } from "antd";
import { MailOutlined } from "@ant-design/icons";
import { requestPasswordReset } from "../../../requests/Account";

/** The server answers the same for unknown emails, so the UI always confirms. */
export const ForgotPasswordForm: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const [sentTo, setSentTo] = useState(""),
    send = ({ email }: { email: string }) =>
      requestPasswordReset(email).finally(() => setSentTo(email));

  return sentTo ? (
    <>
      <Alert
        type="success"
        showIcon
        message="Check your email"
        description={\`If \${sentTo} has an account, a reset link is on its way.\`}
      />
      <Button type="link" block onClick={onBack}>
        Back to sign in
      </Button>
    </>
  ) : (
    <Form layout="vertical" onFinish={send} autoComplete="off">
      <Form.Item
        name="email"
        rules={[
          { required: true, message: "Please input your email!" },
          { type: "email", message: "Please enter a valid email!" },
        ]}
      >
        <Input prefix={<MailOutlined />} placeholder="Email" size="large" />
      </Form.Item>
      <Button type="primary" htmlType="submit" block size="large">
        Email me a reset link
      </Button>
      <Button type="link" block onClick={onBack}>
        Back to sign in
      </Button>
    </Form>
  );
};
`,
    },
    "add_auth_forgot_password_form",
  );

const add_auth_recover_account_form = async ({ LibDir }: ApiAppData) =>
  generateFile(
    {
      dir: join(LibDir || "", "lib/typescript/components/auth/login"),
      filename: "RecoverAccountForm.tsx",
      content: `/**
 * Sign-in modal view that signs in with a recovery code when no passkey or second factor is at hand.
 *
 * @module components/auth/login/RecoverAccountForm
 * @example
 * \`\`\`tsx
 * import { RecoverAccountForm } from "./login/RecoverAccountForm";
 * <RecoverAccountForm onSignedIn={finish} onLocked={showLocked} onBack={back} />;
 * \`\`\`
 */
import React from "react";
import { Button, Divider, Form, Input, Typography, message } from "antd";
import { KeyOutlined } from "@ant-design/icons";
import { useDispatch } from "react-redux";
import type { Dispatch } from "redux";
import { recoverWithCode } from "../../../requests/Passkeys";
import type { Locked } from "../../../requests/AdminLog";
import { showRecoveryCodes } from "../RecoveryCodes";
import { lockedIn } from "./LockedNotice";

export interface RecoverAccountFormProps {
  onSignedIn: () => void;
  onLocked: (locked: Locked) => void;
  onForgotPassword: () => void;
  onBack: () => void;
}

/** Lost every passkey and password: a recovery code signs in once, then set things up again in Account. */
export const RecoverAccountForm: React.FC<RecoverAccountFormProps> = ({
  onSignedIn,
  onLocked,
  onForgotPassword,
  onBack,
}) => {
  const dispatch = useDispatch<Dispatch>(),
    /** Codes are lower case letters and digits; take the first if a whole list was pasted */
    normalize = (text: string) =>
      (text.trim().split(/\\s+/)[0] || "").replace(/-/g, "").toLowerCase(),
    recover = ({ code }: { code: string }) =>
      recoverWithCode(normalize(code), dispatch)
        .then((res) => {
          showRecoveryCodes(res.recovery_codes);
          message.success("Signed in. Add a new passkey or password under Account → Security.");
          onSignedIn();
        })
        .catch((e) => {
          const locked = lockedIn(e);
          showRecoveryCodes(e.data?.recovery_codes);
          if (locked) return onLocked(locked);
          message.error(e.message === "invalid_code" ? "That code is not valid" : e.message);
        });

  return (
    <>
      <Typography.Paragraph>
        Enter one of the recovery codes you saved when you registered.
      </Typography.Paragraph>
      <Form layout="vertical" onFinish={recover} autoComplete="off">
        <Form.Item
          name="code"
          rules={[{ required: true, message: "Enter a recovery code" }]}
        >
          <Input
            prefix={<KeyOutlined />}
            placeholder="e.g. 2do4ksa4vebtqmw5"
            size="large"
            className="recovery-code-input"
            spellCheck={false}
          />
        </Form.Item>
        <Button type="primary" htmlType="submit" block size="large">
          Use code
        </Button>
      </Form>
      <Divider plain>No recovery codes?</Divider>
      <Button block onClick={onForgotPassword}>
        Reset password by email
      </Button>
      <Button type="link" block onClick={onBack}>
        Back to sign in
      </Button>
    </>
  );
};
`,
    },
    "add_auth_recover_account_form",
  );

const add_auth_two_factor_form = async ({ LibDir }: ApiAppData) =>
  generateFile(
    {
      dir: join(LibDir || "", "lib/typescript/components/auth/login"),
      filename: "TwoFactorForm.tsx",
      content: `/**
 * Sign-in modal view that finishes a password sign-in with an authenticator or email code.
 *
 * @module components/auth/login/TwoFactorForm
 * @example
 * \`\`\`tsx
 * import { TwoFactorForm } from "./login/TwoFactorForm";
 * <TwoFactorForm pending={pending} onSignedIn={finish} onLocked={showLocked} onBack={back} />;
 * \`\`\`
 */
import React, { useState } from "react";
import { Button, Form, Input, Segmented, Typography, message } from "antd";
import { useDispatch } from "react-redux";
import type { Dispatch } from "redux";
import {
  completeTwoFactor,
  sendSignInEmailCode,
  type TwoFactorChallenge,
  type TwoFactorMethod,
} from "../../../requests/Account";
import { showRecoveryCodes } from "../RecoveryCodes";
import type { Locked } from "../../../requests/AdminLog";
import { lockedIn } from "./LockedNotice";
import { TotpSetupForm } from "./TotpSetupForm";

const labels: Record<TwoFactorMethod, string> = {
  totp: "Authenticator app",
  email: "Email code",
};
const prompts: Record<TwoFactorMethod, string> = {
  totp: "Enter the six digit code from your authenticator app.",
  email: "Send a code to your email, then enter it here.",
};

export interface TwoFactorFormProps {
  pending: TwoFactorChallenge;
  onSignedIn: () => void;
  /** Someone who just registered is never locked, so only sign-in passes it */
  onLocked?: (locked: Locked) => void;
  onBack: () => void;
}

/** Second step of a password sign-in for accounts that require two factors. A challenge that needs an authenticator set up first opens TotpSetupForm, also after its email is verified. */
export const TwoFactorForm: React.FC<TwoFactorFormProps> = (props) => {
  const [current, setCurrent] = useState(props.pending);

  return current.setup_required && !current.verify_email ? (
    <TotpSetupForm
      challenge={current.challenge}
      onSignedIn={props.onSignedIn}
      onBack={props.onBack}
    />
  ) : (
    <CodeForm {...props} pending={current} onChallenge={setCurrent} />
  );
};

const CodeForm: React.FC<
  TwoFactorFormProps & { onChallenge: (next: TwoFactorChallenge) => void }
> = ({ pending, onSignedIn, onLocked, onBack, onChallenge }) => {
  const dispatch = useDispatch<Dispatch>(),
    [method, setMethod] = useState<TwoFactorMethod>(pending.methods[0]),
    [loading, setLoading] = useState(false),
    sendCode = () =>
      sendSignInEmailCode(pending.challenge)
        .then(() => message.success("Code sent"))
        .catch((e) => message.error(e.message)),
    verify = ({ code }: { code: string }) => {
      setLoading(true);
      completeTwoFactor(pending.challenge, method, code.trim(), dispatch)
        .then((res: { recovery_codes?: string[]; two_factor?: TwoFactorChallenge }) => {
          showRecoveryCodes(res?.recovery_codes);
          return res?.two_factor ? onChallenge(res.two_factor) : onSignedIn();
        })
        .catch((e) => {
          const locked = lockedIn(e);
          if (locked) return onLocked?.(locked);
          message.error(
            e.message === "invalid_challenge" ? "Sign-in expired, start again" : "Invalid code",
          );
        })
        .finally(() => setLoading(false));
    };

  return (
    <Form layout="vertical" onFinish={verify} autoComplete="off">
      {pending.methods.length > 1 && (
        <Form.Item>
          <Segmented
            block
            value={method}
            onChange={(value) => setMethod(value as TwoFactorMethod)}
            options={pending.methods.map((value) => ({
              value,
              label: labels[value],
            }))}
          />
        </Form.Item>
      )}
      <Typography.Paragraph>
        {pending.verify_email
          ? "Confirm your email to continue. We sent a code to it; enter it below."
          : prompts[method]}
      </Typography.Paragraph>
      {method === "email" && (
        <Form.Item>
          <Button block onClick={sendCode}>
            {pending.verify_email ? "Send another code" : "Send code"}
          </Button>
        </Form.Item>
      )}
      <Form.Item
        name="code"
        rules={[{ required: true, message: "Enter your code" }]}
      >
        <Input
          size="large"
          placeholder="123456"
          inputMode="numeric"
          maxLength={6}
          autoFocus
        />
      </Form.Item>
      <Button
        type="primary"
        htmlType="submit"
        block
        size="large"
        loading={loading}
      >
        Verify
      </Button>
      <Button type="link" block onClick={onBack}>
        Back
      </Button>
    </Form>
  );
};
`,
    },
    "add_auth_two_factor_form",
  );

const add_auth_account_requests = async ({ LibDir }: ApiAppData) =>
  generateFile(
    {
      dir: join(LibDir || "", "lib/typescript/requests"),
      filename: "Account.tsx",
      content: `/**
 * Requests for the signed-in user's account: email changes, connected OAuth accounts, two-factor
 * security, passwords, sessions and the second step of a password sign-in.
 *
 * @module requests/Account
 * @example
 * \`\`\`ts
 * import { getSecurity, listOAuthAccounts } from "@requests/Account";
 * const security = await getSecurity();
 * \`\`\`
 */
import type { Dispatch } from "redux";
import { Request, type RequestError } from "./index";
import { api, signedIn, type Invitation } from "./Passkeys";
import type { Account } from "../state/User";

type TwoFactorMethod = "totp" | "email";

type Security = {
  two_factor_enabled: boolean;
  methods: TwoFactorMethod[];
  totp_enabled: boolean;
  email_otp_enabled: boolean;
  email_available: boolean;
  /** The server's require_2fa: email codes count as on and the requirement is locked */
  required_by_server: boolean;
  /** An account the user owns, or one above it, requires two-factor (only while the server does not) */
  required_by_account: boolean;
  /** Emailed codes count as a second factor: off when the server or an account above turns them off */
  email_codes_allowed: boolean;
  /** Two-factor is required but no method the user has is accepted: set up an authenticator */
  setup_required: boolean;
  has_password: boolean;
  recovery_codes_remaining: number;
};

/** A password sign-in that still needs a second factor answers with a challenge instead of a token. verify_email: under require_2fa a new or unverified email is confirmed with an emailed code first. */
type TwoFactorChallenge = {
  challenge: string;
  methods: TwoFactorMethod[];
  verify_email?: boolean;
  /** Two-factor is required and nothing the user has is accepted: scan an authenticator first */
  setup_required?: boolean;
};

type AccountSecuritySettings = {
  require_2fa: boolean;
  allow_email_codes: boolean;
};

/** An account's own security settings, what accounts above it and the server set, and whether the user may change them */
type AccountSecurity = AccountSecuritySettings & {
  id: string;
  inherited: AccountSecuritySettings;
  server: AccountSecuritySettings;
  can_edit: boolean;
};

/** Why a change is made. The server requires it when anyone else is affected, and emails it to them */
type Reason = { reason?: string };

const security = (res: { data: Security }) => res.data;

/** Account security (signed in) */
const getSecurity = (): Promise<Security> =>
  api("users/security").then(security);
const setTwoFactorRequired = (enabled: boolean): Promise<Security> =>
  api("users/security", "PUT", { two_factor_enabled: enabled }).then(security);

const newTotpSecret = (): Promise<{ secret: string; uri: string }> =>
  api("users/security/totp", "POST");
const enableTotp = (secret: string, code: string): Promise<Security> =>
  api("users/security/totp", "PUT", { secret, code }).then(security);
const disableTotp = (): Promise<Security> =>
  api("users/security/totp", "DELETE").then(security);

const sendEmailSetupCode = () => api("users/security/email", "POST");
const enableEmailCodes = (code: string): Promise<Security> =>
  api("users/security/email", "PUT", { code }).then(security);
const disableEmailCodes = (): Promise<Security> =>
  api("users/security/email", "DELETE").then(security);

const changePassword = (attrs: {
  current_password?: string;
  password: string;
  password_confirmation: string;
}) => api("users/password", "PUT", attrs);

const signOutEverywhere = () => api("users/sessions", "DELETE");

/** Signed out */
const passwordSignIn = (
  credentials: { email: string; password: string },
  dispatch: Dispatch,
): Promise<{ two_factor?: TwoFactorChallenge }> =>
  api("users/log_in", "POST", { user: credentials }).then((res) =>
    res.two_factor ? res : signedIn(dispatch)(res),
  );

const sendSignInEmailCode = (challenge: string) =>
  api("users/log_in/two_factor/email", "POST", { challenge });
/** A verified email can still need an authenticator set up: then the answer is a new challenge. */
const signedInOrChallenge =
  (dispatch: Dispatch) => (res: { two_factor?: TwoFactorChallenge; recovery_codes?: string[] }) =>
    res.two_factor ? res : signedIn(dispatch)(res);
const completeTwoFactor = (
  challenge: string,
  method: TwoFactorMethod,
  code: string,
  dispatch: Dispatch,
) =>
  api("users/log_in/two_factor", "POST", { challenge, method, code }).then(
    signedInOrChallenge(dispatch),
  );
const newSignInTotp = (challenge: string): Promise<{ secret: string; uri: string }> =>
  api("users/log_in/two_factor/totp", "POST", { challenge });
const completeTotpSetup = (challenge: string, secret: string, code: string, dispatch: Dispatch) =>
  api("users/log_in/two_factor", "POST", {
    challenge,
    method: "totp_setup",
    secret,
    code,
  }).then(signedIn(dispatch));

/** Account security settings (admins and owners change them) */
const getAccountSecurity = (id: string): Promise<AccountSecurity> =>
  api(\`accounts/\${id}/security\`).then(result);
const updateAccountSecurity = (
  id: string,
  attrs: Partial<AccountSecuritySettings> & Reason,
): Promise<AccountSecurity> => api(\`accounts/\${id}/security\`, "PUT", attrs).then(result);

const requestPasswordReset = (email: string) =>
  api("users/reset_password", "POST", { email });
const resetPassword = (
  token: string,
  password: string,
  password_confirmation: string,
) =>
  api(\`users/reset_password/\${token}\`, "PUT", {
    password,
    password_confirmation,
  });
/** Email (signed in): "verify" means a code went to the new email (require_2fa); "changed" means it is saved. */
type EmailChange = { status: "changed" | "verify"; email: string };
const requestEmailChange = (email: string): Promise<EmailChange> =>
  api("users/email", "POST", { email });
const confirmEmailChange = (
  email: string,
  code: string,
): Promise<EmailChange> => api("users/email", "PUT", { email, code });

/** OAuth accounts (signed in) */
type OAuthAccount = {
  id: string;
  provider: string;
  provider_email: string | null;
  inserted_at: string;
};
const listOAuthAccounts = (): Promise<OAuthAccount[]> =>
  api("users/oauth").then((res) => res.data);
const unlinkOAuthAccount = (id: string) => api(\`users/oauth/\${id}\`, "DELETE");
/** Passed to the OAuth popup so the provider account links to this user */
const oauthLinkToken = (): Promise<string> =>
  api("users/oauth/link", "POST").then((res) => res.token);

/** OAuth sign-up: choose the account's email before it is created */
const sendOAuthSignupCode = (pending: string, email: string) =>
  api("oauth/signup/code", "POST", { pending, email });
const completeOAuthSignup =
  (pending: string, email: string, code?: string) => (dispatch: Dispatch) =>
    api("oauth/signup", "POST", { pending, email, code }).then(
      signedIn(dispatch),
    );

/** From the ?confirm=<token> link in the confirmation email */
const confirmAccount = (token: string) => api(\`users/confirm/\${token}\`, "POST");

/** Accounts and their members (signed in) */
type AccountMember = {
  user_id: string;
  email: string;
  role: Account["role"];
  admin: boolean;
  inherited: boolean;
  from_account_id: string | null;
  from_account_name: string | null;
};
const result = (res: { data: any }) => res.data;

const listAccounts = (): Promise<Account[]> => api("accounts").then(result);
const createAccount = (attrs: { name: string; parent_account_id?: string }): Promise<Account> =>
  api("accounts", "POST", attrs).then(result);
const renameAccount = (id: string, name: string, reason?: string): Promise<Account> =>
  api(\`accounts/\${id}\`, "PUT", { name, reason }).then(result);
const moveAccount = (
  id: string,
  parent_account_id: string | null,
  reason?: string,
): Promise<Account> =>
  api(\`accounts/\${id}/parent\`, "PUT", { parent_account_id, reason }).then(result);
const transferAccountOwnership = (id: string, user_id: string, reason: string): Promise<Account> =>
  api(\`accounts/\${id}/owner\`, "PUT", { user_id, reason }).then(result);

const PURGE_NOT_NEEDED = [404, 409];

/**
 * Deletes the app's rows of a deleted account. The server refuses a token signed for an account that is
 * gone, so deleting the current account moves the session first (beforePurge). 404: the app has no tenant
 * entities; 409: the account still exists.
 */
const purgeAccount = (id: string) =>
  Request.API({
    name: "purgeAccount",
    route: \`tenancy/\${id}\`,
    options: { method: "DELETE" },
  }).catch((error: RequestError) => {
    if (!PURGE_NOT_NEEDED.includes(error.status as number)) throw error;
  });
const deleteAccount = (
  id: string,
  {
    reason,
    beforePurge = () => Promise.resolve(),
  }: Reason & { beforePurge?: () => Promise<unknown> } = {},
) =>
  api(\`accounts/\${id}\`, "DELETE", { reason })
    .then(beforePurge)
    .then(() => purgeAccount(id));

const listAccountMembers = (id: string): Promise<AccountMember[]> =>
  api(\`accounts/\${id}/members\`).then(result);
const addAccountMember = (id: string, email: string, reason: string): Promise<AccountMember> =>
  api(\`accounts/\${id}/members\`, "POST", { email, reason }).then(result);
const removeAccountMember = (id: string, user_id: string, reason?: string) =>
  api(\`accounts/\${id}/members/\${user_id}\`, "DELETE", { reason });

/** Invitations into an account. Without an email, anyone with the link can join */
const listAccountInvitations = (id: string): Promise<Invitation[]> =>
  api(\`accounts/\${id}/invitations\`).then(result);
const inviteToAccount = (
  id: string,
  { email, reason }: { email?: string; reason: string },
): Promise<Invitation> =>
  api(\`accounts/\${id}/invitations\`, "POST", { ...(email ? { email } : {}), reason }).then(result);
const withdrawAccountInvitation = (id: string, invitation_id: string) =>
  api(\`accounts/\${id}/invitations/\${invitation_id}\`, "DELETE");
const joinAccount = (token: string): Promise<Account> =>
  api("accounts/join", "POST", { token }).then(result);

export {
  listAccounts,
  createAccount,
  renameAccount,
  deleteAccount,
  moveAccount,
  transferAccountOwnership,
  listAccountMembers,
  addAccountMember,
  removeAccountMember,
  listAccountInvitations,
  inviteToAccount,
  withdrawAccountInvitation,
  joinAccount,
  completeOAuthSignup,
  confirmEmailChange,
  listOAuthAccounts,
  oauthLinkToken,
  requestEmailChange,
  sendOAuthSignupCode,
  unlinkOAuthAccount,
  confirmAccount,
  getSecurity,
  setTwoFactorRequired,
  newTotpSecret,
  enableTotp,
  disableTotp,
  sendEmailSetupCode,
  enableEmailCodes,
  disableEmailCodes,
  changePassword,
  signOutEverywhere,
  passwordSignIn,
  sendSignInEmailCode,
  completeTwoFactor,
  newSignInTotp,
  completeTotpSetup,
  getAccountSecurity,
  updateAccountSecurity,
  requestPasswordReset,
  resetPassword,
};
export type {
  AccountMember,
  AccountSecurity,
  AccountSecuritySettings,
  EmailChange,
  OAuthAccount,
  Security,
  TwoFactorMethod,
  TwoFactorChallenge,
};
`,
    },
    "add_auth_account_requests",
  );

const add_auth_two_factor = async ({
  ApiNameCamel,
  ApiNameSnake,
  AppDir,
  AppNameCamel,
  AppNameSnake,
}: ApiAppData) =>
  generateFile(
    {
      dir: join(
        AppDir || "",
        `${AppNameSnake}_${ApiNameSnake}/lib/${AppNameSnake}_${ApiNameSnake}/accounts`,
      ),
      filename: "two_factor.ex",
      content: `defmodule ${ApiNameCamel}.Accounts.TwoFactor do
  @moduledoc """
  Second factors for password sign-in: an authenticator app (TOTP) and codes sent by email.

  Passkeys and recovery codes already prove possession, so only the password
  path asks for a second factor, and only while the user requires it.

  ## Examples

      ${ApiNameCamel}.Accounts.TwoFactor.methods(user)
      ${ApiNameCamel}.Accounts.TwoFactor.challenge_payload(user)

  Requirements are read from the given accounts and every account above them, walking parent_account_id.

  A TOTP code is rejected if it falls in a period that already signed in, so it cannot be replayed.

  Dropping the last two-factor method also drops the requirement, so nobody is locked out.
  """
  import Ecto.Query, warn: false

  alias Ecto.Changeset

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.{Account, AdminLog, User, UserNotifier, UserToken}
  alias ${ApiNameCamel}.Accounts.Offers

  alias ${AppNameCamel}.AuthRepo, as: Repo

  @issuer "${AppNameCamel}"
  @email_context "email_otp"
  @email_code_minutes 10
  @challenge_salt "two_factor"
  @challenge_seconds 300

  @doc "Whether email is set up (config/<env>/external_service_keys/email.exs), so email codes can be offered."
  def email_available?, do: Application.get_env(:${AppNameSnake}, :email, [])[:enabled] != false

  @doc """
  The server's \`require_2fa\` setting (config/<env>/config.exs). While on, every account
  counts as having email codes on and must use a second factor; accounts keep their own
  settings underneath, so turning it off restores them.
  """
  def server_required?, do: Application.get_env(:${AppNameSnake}, :require_2fa, false) == true

  @doc "Whether the server accepts emailed codes as a second factor (env ALLOW_EMAIL_CODES)."
  def server_email_codes?, do: Application.get_env(:${AppNameSnake}, :allow_email_codes, true) != false

  @doc """
  Whether an account the user owns, or any account above it, turns emailed codes off.
  """
  def account_blocks_email_codes?(%User{} = user),
    do: owned_chain_has?(user, :allow_email_codes, false)

  @doc """
  Whether emailed codes count as a second factor for the user: the server's setting wins,
  then any account up the chain that turns them off. Verifying a new email still uses a code.
  """
  def email_codes_allowed?(%User{} = user),
    do: server_email_codes?() and not account_blocks_email_codes?(user)

  @doc """
  Whether an account the user owns, or any account above it, sets \`require_2fa\`.
  Only read while the server's require_2fa is off; see enforced_by/1.
  """
  def account_required?(%User{} = user), do: owned_chain_has?(user, :require_2fa, true)

  @doc """
  What forces two-factor on for the user, highest first: \`:required_by_server\`, then
  \`:required_by_account\`, or nil when the user decides. Accounts are not read while
  the server requires it.
  """
  def enforced_by(%User{} = user) do
    cond do
      server_required?() -> :required_by_server
      account_required?(user) -> :required_by_account
      true -> nil
    end
  end

  @doc "Whether the server or one of the user's accounts forces two-factor on."
  def enforced?(%User{} = user), do: enforced_by(user) != nil

  @doc """
  Sets \`require_2fa\` on an account, which then covers it and every account below it.
  Only someone who can manage the account (see can_manage?/2) can change it.
  """
  def set_account_required(%Account{} = account, enabled, opts),
    do: set_account_security(account, %{require_2fa: enabled == true}, opts)

  @account_settings [:require_2fa, :allow_email_codes]

  @doc """
  Sets an account's security settings (\`require_2fa\`, \`allow_email_codes\`), which then cover
  it and every account below it. Only someone who can manage the account (see can_manage?/2), or an
  app admin, whom the caller checked and passes as \`as: :app_admin\`. Takes the options of
  \`${ApiNameCamel}.Accounts.AdminLog.record/3\`.
  """
  def set_account_security(%Account{} = account, attrs, opts) do
    changes =
      attrs
      |> Map.new(fn {k, v} -> {to_string(k), v} end)
      |> Map.take(Enum.map(@account_settings, &to_string/1))
      |> Map.new(fn {k, v} -> {String.to_existing_atom(k), v == true} end)

    if opts[:as] == :app_admin or can_manage?(opts[:by], account),
      do: change_security(account, changes, opts),
      else: {:error, :forbidden}
  end

  defp change_security(%Account{id: id} = account, changes, opts) do
    covered = fn _rows -> Accounts.people([id | Accounts.descendant_ids(id)]) end
    opts = Keyword.merge(opts, account: account, affected: covered)

    AdminLog.record(:account_policy_changed, opts, fn %{account: account} ->
      changeset = Changeset.change(account, changes)

      with {:ok, account} <- Repo.update(changeset),
           do: Accounts.unless_same(account, changeset.changes == %{}, changeset.changes)
    end)
  end

  @doc "Whether the user owns the account or one above it, or holds its account_admin."
  def can_manage?(%User{id: user_id} = user, %Account{id: account_id}),
    do:
      from(a in Account, where: a.id == ^account_id)
      |> account_chain()
      |> where([a], a.owner_id == ^user_id)
      |> Repo.exists?() or Offers.admin?(user, account_id)

  @typedoc "Whether two-factor is required and email codes are allowed."
  @type requirement :: %{require_2fa: boolean(), allow_email_codes: boolean()}

  @typedoc "An account's security settings, as \`account_security/2\` returns them."
  @type account_security :: %{
          id: Ecto.UUID.t(),
          require_2fa: boolean(),
          allow_email_codes: boolean(),
          inherited: requirement(),
          server: requirement(),
          can_edit: boolean()
        }

  @typedoc "What a sign-in answers with when a second factor is needed."
  @type challenge_payload :: %{
          challenge: String.t(),
          methods: [String.t()],
          verify_email: boolean(),
          setup_required: boolean()
        }

  @typedoc "The user's second factors, as \`status/1\` returns them."
  @type status :: %{
          two_factor_enabled: boolean(),
          methods: [String.t()],
          totp_enabled: boolean(),
          email_otp_enabled: boolean(),
          email_available: boolean(),
          email_codes_allowed: boolean(),
          setup_required: boolean(),
          required_by_server: boolean(),
          required_by_account: boolean(),
          has_password: boolean()
        }

  @typedoc "The user's second factors plus how many recovery codes are left."
  @type security_status :: %{
          two_factor_enabled: boolean(),
          methods: [String.t()],
          totp_enabled: boolean(),
          email_otp_enabled: boolean(),
          email_available: boolean(),
          email_codes_allowed: boolean(),
          setup_required: boolean(),
          required_by_server: boolean(),
          required_by_account: boolean(),
          has_password: boolean(),
          recovery_codes_remaining: non_neg_integer()
        }

  @doc "The user's second factors with the count of unused recovery codes."
  @spec security_status(User.t(), non_neg_integer()) :: security_status()
  def security_status(%User{} = user, remaining),
    do: user |> status() |> Map.put(:recovery_codes_remaining, remaining)

  @doc """
  An account's security settings as the account page shows them: its own values, what the
  accounts above it and the server already set, and whether the user can change them.
  """
  @spec account_security(User.t(), Account.t()) :: account_security()
  def account_security(%User{} = user, %Account{id: id} = account) do
    above = from(a in Account, where: a.id in ^Account.ancestor_ids(id, 50)) |> Repo.all()

    %{
      id: id,
      require_2fa: account.require_2fa,
      allow_email_codes: account.allow_email_codes,
      inherited: %{
        require_2fa: Enum.any?(above, & &1.require_2fa),
        allow_email_codes: Enum.all?(above, & &1.allow_email_codes)
      },
      server: %{require_2fa: server_required?(), allow_email_codes: server_email_codes?()},
      can_edit: can_manage?(user, account)
    }
  end

  defp owned_chain_has?(%User{id: user_id}, field, value),
    do:
      from(a in Account, where: a.owner_id == ^user_id)
      |> account_chain()
      |> where([a], field(a, ^field) == ^value)
      |> Repo.exists?()

  defp account_chain(base) do
    chain =
      base
      |> select([a], %{id: a.id, parent_account_id: a.parent_account_id})
      |> union_all(
        ^from(a in Account,
          join: c in "account_chain",
          on: c.parent_account_id == a.id,
          select: %{id: a.id, parent_account_id: a.parent_account_id}
        )
      )

    Account
    |> recursive_ctes(true)
    |> with_cte("account_chain", as: ^chain)
    |> join(:inner, [a], c in "account_chain", on: c.id == a.id)
  end

  defp email_on?(%User{email_otp_enabled_at: enabled_at} = user),
    do: email_codes_allowed?(user) and (not is_nil(enabled_at) or enforced?(user))

  @doc "The second factors the user has set up and can use right now."
  def methods(%User{} = user),
    do:
      [totp: user.totp_enabled_at, email: email_available?() && email_on?(user)]
      |> Enum.filter(&elem(&1, 1))
      |> Enum.map(&to_string(elem(&1, 0)))

  @doc """
  Under require_2fa an account's email must be verified, with an emailed code, before it
  can sign in. New sign-ups and accounts that never verified get an email-only challenge.
  """
  def email_unverified?(%User{confirmed_at: confirmed_at}),
    do: server_required?() and email_available?() and is_nil(confirmed_at)

  @doc "The methods a sign-in challenge accepts: only email while the email is unverified."
  def challenge_methods(%User{} = user),
    do: if(email_unverified?(user), do: ["email"], else: methods(user))

  @doc "What a sign-in or sign-up answers with when a second factor is needed."
  @spec challenge_payload(User.t()) :: challenge_payload()
  def challenge_payload(%User{} = user),
    do: %{
      challenge: challenge(user),
      methods: challenge_methods(user),
      verify_email: email_unverified?(user),
      setup_required: setup_required?(user)
    }

  @doc """
  Whether the server or an account requires two-factor but the user has no method it accepts
  (no authenticator, and emailed codes off). Sign-in then sets up an authenticator first.
  """
  def setup_required?(%User{} = user), do: enforced?(user) and methods(user) == []

  @doc "Whether a password sign-in must stop for a second factor, or to set one up."
  def challenge?(%User{} = user), do: required?(user) or setup_required?(user)

  @doc "Marks the email verified; a correct emailed code proves it."
  def confirm_email(%User{confirmed_at: nil} = user), do: save(user, confirmed_at: now())
  def confirm_email(%User{} = user), do: {:ok, user}

  @doc "Whether password sign-in must be followed by a second factor."
  def required?(%User{two_factor_enabled: enabled} = user),
    do: (enabled or enforced?(user)) and methods(user) != []

  @doc "Everything the account security page shows."
  @spec status(User.t()) :: status()
  def status(%User{} = user) do
    enforced_by = enforced_by(user)

    %{
      two_factor_enabled: required?(user),
      methods: methods(user),
      totp_enabled: not is_nil(user.totp_enabled_at),
      email_otp_enabled: email_on?(user),
      email_available: email_available?(),
      email_codes_allowed: email_codes_allowed?(user),
      setup_required: setup_required?(user),
      required_by_server: enforced_by == :required_by_server,
      required_by_account: enforced_by == :required_by_account,
      has_password: not is_nil(user.hashed_password)
    }
  end

  @doc "Turns the second-factor requirement on or off; on needs at least one method."
  def set_required(%User{totp_enabled_at: nil, email_otp_enabled_at: nil}, true),
    do: {:error, :no_methods}

  def set_required(%User{} = user, enabled) do
    case {enabled == true, enforced_by(user)} do
      {false, by} when not is_nil(by) -> {:error, by}
      {on, _} -> save(user, two_factor_enabled: on)
    end
  end

  @doc "A fresh secret and the otpauth URI an authenticator app scans."
  def new_totp do
    secret = NimbleTOTP.secret()
    %{secret: Base.encode32(secret, padding: false), secret_bytes: secret}
  end

  @doc "The otpauth URI an authenticator app scans for the given encoded secret."
  def totp_uri(%User{email: email}, encoded_secret),
    do:
      NimbleTOTP.otpauth_uri("#{@issuer}:#{email}", decode_secret!(encoded_secret),
        issuer: @issuer
      )

  @doc "Stores the secret once the user proves their app produces matching codes."
  def enable_totp(%User{} = user, encoded_secret, code) do
    with {:ok, secret} <- decode_secret(encoded_secret),
         true <- NimbleTOTP.valid?(secret, to_string(code)) || {:error, :invalid_code} do
      save(user, totp_secret: secret, totp_enabled_at: now())
    end
  end

  @doc "Turns off authenticator app codes and clears the stored secret."
  def disable_totp(%User{} = user),
    do: user |> update_and_relax(totp_secret: nil, totp_enabled_at: nil, totp_last_used_at: nil)

  defp verify_totp(%User{totp_secret: secret} = user, code) when is_binary(secret) do
    if NimbleTOTP.valid?(secret, to_string(code), since: user.totp_last_used_at),
      do: save(user, totp_last_used_at: now()),
      else: {:error, :invalid_code}
  end

  defp verify_totp(_user, _code), do: {:error, :invalid_code}

  @doc "Emails a six digit code, replacing any code sent before."
  def deliver_email_code(%User{} = user) do
    code = new_code()

    Repo.delete_all(UserToken.by_user_and_contexts_query(user, [@email_context]))

    Repo.insert!(%UserToken{
      token: hash(code),
      context: @email_context,
      sent_to: user.email,
      user_id: user.id
    })

    UserNotifier.deliver_two_factor_code(user, code)
  end

  @doc "Turns on email codes once the user enters one we sent, where email codes are allowed."
  def enable_email(%User{} = user, code) do
    with true <- email_codes_allowed?(user) || {:error, :email_codes_off},
         {:ok, user} <- verify_email(user, code),
         do: save(user, email_otp_enabled_at: now())
  end

  @doc "Turns off email codes, unless the server or an account requires them."
  def disable_email(%User{} = user) do
    case enforced_by(user) do
      nil -> update_and_relax(user, email_otp_enabled_at: nil)
      by -> {:error, by}
    end
  end

  defp verify_email(%User{} = user, code) do
    from(t in UserToken,
      where:
        t.user_id == ^user.id and t.context == @email_context and
          t.token == ^hash(to_string(code)),
      where: t.inserted_at > ago(@email_code_minutes, "minute")
    )
    |> Repo.delete_all()
    |> case do
      {1, _} -> {:ok, user}
      _ -> {:error, :invalid_code}
    end
  end

  @doc """
  Clears the user's authenticator, emailed codes and own two-factor requirement, whatever their
  accounts enforce. Where two-factor is enforced, the next sign-in asks for it again.
  """
  def reset(%User{} = user),
    do:
      save(user,
        totp_secret: nil,
        totp_enabled_at: nil,
        totp_last_used_at: nil,
        email_otp_enabled_at: nil,
        two_factor_enabled: false
      )

  @doc "A short-lived token standing in for a correct password until the second factor arrives."
  def challenge(%User{id: id}), do: Phoenix.Token.sign(${ApiNameCamel}.Endpoint, @challenge_salt, id)

  @doc """
  The user a challenge token from challenge/1 stands for, while it is still valid. They can be
  locked: they are told why, but only after the second factor.
  """
  def challenged_user(challenge) do
    with {:ok, id} <-
           Phoenix.Token.verify(${ApiNameCamel}.Endpoint, @challenge_salt, challenge,
             max_age: @challenge_seconds
           ),
         %User{} = user <- Repo.get(User, id) do
      {:ok, user}
    else
      _ -> {:error, :invalid_challenge}
    end
  end

  @doc "Checks a code for one of the user's enabled methods."
  def verify(%User{} = user, method, code) do
    case {method, method in challenge_methods(user)} do
      {_, false} -> {:error, :method_not_enabled}
      {"totp", true} -> verify_totp(user, code)
      {"email", true} -> verify_email(user, code)
    end
  end

  defp update_and_relax(user, changes) do
    with {:ok, user} <- save(user, changes) do
      if methods(user) == [], do: save(user, two_factor_enabled: false), else: {:ok, user}
    end
  end

  defp save(user, changes), do: user |> Changeset.change(changes) |> Repo.update()

  defp decode_secret(encoded) when is_binary(encoded) do
    case Base.decode32(String.upcase(encoded), padding: false) do
      {:ok, secret} when byte_size(secret) >= 10 -> {:ok, secret}
      _ -> {:error, :invalid_secret}
    end
  end

  defp decode_secret(_), do: {:error, :invalid_secret}

  defp decode_secret!(encoded), do: encoded |> decode_secret() |> elem(1)

  @doc "A random six digit code."
  def new_code,
    do:
      6
      |> :crypto.strong_rand_bytes()
      |> :binary.decode_unsigned()
      |> rem(1_000_000)
      |> Integer.to_string()
      |> String.pad_leading(6, "0")

  @doc "How codes are stored: only their hash is kept."
  def hash(code), do: :crypto.hash(:sha256, to_string(code))

  defp now, do: DateTime.utc_now() |> DateTime.truncate(:second)
end
`,
    },
    "add_auth_two_factor",
  );

const add_auth_password_json_controller = async ({
  AppNameCamel: _AppNameCamel,
  ApiNameCamel,
  ApiNameSnake,
  AppDir,
  AppNameSnake,
}: ApiAppData) =>
  generateFile(
    {
      dir: join(
        AppDir || "",
        `${AppNameSnake}_${ApiNameSnake}/lib/${AppNameSnake}_${ApiNameSnake}/controllers`,
      ),
      filename: "password_json_controller.ex",
      content: `defmodule ${ApiNameCamel}.PasswordJSONController do
  @moduledoc """
  Changing, setting and resetting passwords for the UI.

  ## Examples

      post("/users/reset_password", PasswordJSONController, :request_reset)
      put("/users/password", PasswordJSONController, :update)

  The bodies are built inline and declared in __openapi__/0 for mix swagger.update.
  """
  use ${ApiNameCamel}, :controller
  use ImmSpecNSwag.DeclareAuth

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.ApiSchemas

  alias ImmSpecNSwag.ImmErrorBody, as: ErrorBody

  @doc false
  def __openapi__,
    do: %{
      request_reset: %{
        request: %{type: "object", required: ["email"], properties: %{email: %{type: "string", format: "email"}}},
        responses: %{200 => ApiSchemas.status("sent")}
      },
      reset: %{
        request: %{
          type: "object",
          required: ["password"],
          properties: %{
            password: %{type: "string", format: "password"},
            password_confirmation: %{type: "string", format: "password"}
          }
        },
        responses: %{200 => ApiSchemas.status("reset")}
      }
    }

  @doc "POST /api/users/reset_password: emails reset instructions when the email has an account; always answers ok. Always answers the same way so the endpoint does not reveal which emails have accounts."
  @auth :public
  def request_reset(conn, %{"email" => email}) when is_binary(email) do
    if user = Accounts.get_user_by_email(email),
      do: Accounts.deliver_user_reset_password_instructions(user, &${ApiNameCamel}.UIUrl.link(conn, "reset", &1))

    json(conn, ${ApiNameCamel}.ResponseBodies.status("sent"))
  end

  @doc "PUT /api/users/reset_password/:token: sets a new password for the reset token."
  @auth :public
  def reset(conn, %{"token" => token} = params) do
    with %Accounts.User{} = user <- Accounts.get_user_by_reset_password_token(token),
         {:ok, _user} <- Accounts.reset_user_password(user, Map.take(params, ["password", "password_confirmation"])) do
      json(conn, ${ApiNameCamel}.ResponseBodies.status("reset"))
    else
      nil -> conn |> put_status(:not_found) |> json(ErrorBody.error("invalid_token"))
      {:error, changeset} -> errors(conn, changeset)
    end
  end

  @doc "PUT /api/users/password: changes the current user password after checking the current one. Passkey-only accounts have no password yet, so they set one without the current password."
  @auth :user
  def update(conn, params) do
    case Accounts.set_user_password(conn.assigns.current_user, params["current_password"], params) do
      {:ok, _user} -> json(conn, ${ApiNameCamel}.ResponseBodies.status("updated"))
      {:error, changeset} -> errors(conn, changeset)
    end
  end

  defp errors(conn, changeset),
    do:
      conn
      |> put_status(:unprocessable_entity)
      |> json(ErrorBody.field_errors(changeset))
end
`,
    },
    "add_auth_password_json_controller",
  );

const add_auth_security_json_controller = async ({
  ApiNameCamel,
  ApiNameSnake,
  AppDir,
  AppNameCamel,
  AppNameSnake,
}: ApiAppData) =>
  generateFile(
    {
      dir: join(
        AppDir || "",
        `${AppNameSnake}_${ApiNameSnake}/lib/${AppNameSnake}_${ApiNameSnake}/controllers`,
      ),
      filename: "security_json_controller.ex",
      content: `defmodule ${ApiNameCamel}.SecurityJSONController do
  @moduledoc """
  Account security for the signed-in user: two-factor methods and the requirement toggle.

  ## Examples

      get("/users/security", SecurityJSONController, :show)
      post("/users/security/totp", SecurityJSONController, :new_totp)

  The bodies are built inline and declared in __openapi__/0 for mix swagger.update.
  """
  use ${ApiNameCamel}, :controller
  use ImmSpecNSwag.DeclareAuth

  alias Ithibati.Identity.RecoveryCodes

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.{Account, TwoFactor}
  alias ${ApiNameCamel}.{AccountErrors, AdminChange, ApiSchemas}

  alias ${AppNameCamel}.AuthRepo, as: Repo
  alias ImmSpecNSwag.ImmErrorBody, as: ErrorBody

  @doc false
  def __openapi__,
    do: %{
      show: %{responses: %{200 => ApiSchemas.security()}},
      update: %{
        request: %{type: "object", required: ["two_factor_enabled"], properties: %{two_factor_enabled: %{type: "boolean"}}},
        responses: %{200 => ApiSchemas.security()}
      },
      new_totp: %{
        request: ApiSchemas.empty(),
        responses: %{
          200 => %{
            type: "object",
            required: ["secret", "uri"],
            properties: %{
              secret: %{type: "string", description: "Confirm it with enable_totp before it is stored"},
              uri: %{type: "string", format: "uri", description: "otpauth:// URI for authenticator apps"}
            }
          }
        }
      },
      enable_totp: %{
        request: %{type: "object", required: ["secret", "code"], properties: %{secret: %{type: "string"}, code: %{type: "string"}}},
        responses: %{200 => ApiSchemas.security()}
      },
      disable_totp: %{responses: %{200 => ApiSchemas.security()}},
      send_email_code: %{request: ApiSchemas.empty(), responses: %{200 => ApiSchemas.status("sent")}},
      enable_email: %{
        request: %{type: "object", required: ["code"], properties: %{code: %{type: "string"}}},
        responses: %{200 => ApiSchemas.security()}
      },
      disable_email: %{responses: %{200 => ApiSchemas.security()}},
      show_account_security: %{responses: %{200 => ApiSchemas.account_security()}},
      update_account_security: %{
        request:
          AdminChange.body([], %{
            require_2fa: %{type: "boolean"},
            allow_email_codes: %{type: "boolean"}
          }),
        responses: %{200 => ApiSchemas.account_security()}
      },
      update_account: %{
        request: AdminChange.body(~w(require_2fa), %{require_2fa: %{type: "boolean"}}),
        responses: %{
          200 => %{
            type: "object",
            required: ["data"],
            properties: %{
              data: %{
                type: "object",
                required: ["id", "require_2fa"],
                properties: %{id: %{type: "string", format: "uuid"}, require_2fa: %{type: "boolean"}}
              }
            }
          }
        }
      }
    }

  @doc "GET /api/users/security: answers the account security status."
  @auth :user
  def show(conn, _params), do: render_status(conn, conn.assigns.current_user)

  @doc "PUT /api/users/security: turns the second-factor requirement on or off."
  @auth :user
  def update(conn, %{"two_factor_enabled" => enabled}),
    do: conn |> respond(TwoFactor.set_required(conn.assigns.current_user, enabled == true))

  @doc "POST /api/users/security/totp: answers a fresh authenticator secret and its otpauth URI. A new secret is only stored once a code from it verifies, see enable_totp."
  @auth :user
  def new_totp(conn, _params) do
    %{secret: secret} = TwoFactor.new_totp()
    json(conn, ${ApiNameCamel}.ResponseBodies.totp_setup(secret, TwoFactor.totp_uri(conn.assigns.current_user, secret)))
  end

  @doc "PUT /api/users/security/totp: enables authenticator codes once a matching code is entered."
  @auth :user
  def enable_totp(conn, %{"secret" => secret, "code" => code}),
    do: conn |> respond(TwoFactor.enable_totp(conn.assigns.current_user, secret, code))

  @doc "DELETE /api/users/security/totp: disables authenticator codes."
  @auth :user
  def disable_totp(conn, _params),
    do: conn |> respond(TwoFactor.disable_totp(conn.assigns.current_user))

  @doc "POST /api/users/security/email: emails a code that enables email codes."
  @auth :user
  def send_email_code(conn, _params) do
    user = conn.assigns.current_user

    case TwoFactor.email_codes_allowed?(user) do
      true ->
        TwoFactor.deliver_email_code(user)
        json(conn, ${ApiNameCamel}.ResponseBodies.status("sent"))

      false ->
        conn |> put_status(:unprocessable_entity) |> json(ErrorBody.error("email_codes_off"))
    end
  end

  @doc "PUT /api/users/security/email: enables email codes once the emailed code is entered."
  @auth :user
  def enable_email(conn, %{"code" => code}),
    do: conn |> respond(TwoFactor.enable_email(conn.assigns.current_user, code))

  @doc "DELETE /api/users/security/email: disables email codes."
  @auth :user
  def disable_email(conn, _params),
    do: conn |> respond(TwoFactor.disable_email(conn.assigns.current_user))

  @doc """
  PUT /api/accounts/:id/require_2fa: requires two-factor for an account and every account
  below it, or stops requiring it. Owners of it or an account above it, and its admins.
  """
  @auth role: :admin, owner: [account: {:param, "id"}]
  def update_account(conn, %{"id" => id, "require_2fa" => enabled}) do
    with {:ok, account} <- fetch_account(id),
         {:ok, account} <-
           TwoFactor.set_account_required(account, enabled == true, AdminChange.by(conn)) do
      json(conn, ${ApiNameCamel}.ResponseBodies.data(${ApiNameCamel}.ResponseBodies.account_two_factor(account)))
    else
      error -> account_error(conn, error)
    end
  end

  @doc "GET /api/accounts/:id/security: the account's security settings, what covers them from above, and whether the user can change them."
  @auth role: :admin, owner: [account: {:param, "id"}]
  def show_account_security(conn, %{"id" => id}) do
    case fetch_account(id) do
      {:ok, account} ->
        json(conn, ${ApiNameCamel}.ResponseBodies.data(TwoFactor.account_security(conn.assigns.current_user, account)))

      error ->
        account_error(conn, error)
    end
  end

  @doc """
  PUT /api/accounts/:id/security: sets \`require_2fa\` and/or \`allow_email_codes\` on an account,
  covering it and every account below it.
  """
  @auth role: :admin, owner: [account: {:param, "id"}]
  def update_account_security(conn, %{"id" => id} = params) do
    user = conn.assigns.current_user

    with {:ok, account} <- fetch_account(id),
         {:ok, account} <-
           TwoFactor.set_account_security(account, params, AdminChange.by(conn)) do
      json(conn, ${ApiNameCamel}.ResponseBodies.data(TwoFactor.account_security(user, account)))
    else
      error -> account_error(conn, error)
    end
  end

  defp fetch_account(id) do
    with {:ok, uuid} <- Ecto.UUID.cast(id),
         %Account{} = account <- Repo.get(Account, uuid),
         false <- Accounts.account_disabled?(uuid),
         do: {:ok, account},
         else: (_ -> {:error, :not_found})
  end

  defp account_error(conn, {:error, :forbidden}),
    do: conn |> put_status(:forbidden) |> json(ErrorBody.error("forbidden"))

  defp account_error(conn, {:error, reason} = error)
       when reason in [:reason_required, :reason_too_long],
       do: AccountErrors.fail(conn, error)

  defp account_error(conn, _error),
    do: conn |> put_status(:not_found) |> json(ErrorBody.error("not_found"))

  defp respond(conn, {:ok, user}), do: render_status(conn, user)

  defp respond(conn, {:error, reason}) when is_atom(reason),
    do: conn |> put_status(:unprocessable_entity) |> json(ErrorBody.error(to_string(reason)))

  defp respond(conn, {:error, _changeset}),
    do: conn |> put_status(:unprocessable_entity) |> json(ErrorBody.error("invalid"))

  defp render_status(conn, user),
    do: json(conn, ${ApiNameCamel}.ResponseBodies.data(TwoFactor.security_status(user, RecoveryCodes.remaining(user))))
end
`,
    },
    "add_auth_security_json_controller",
  );

const add_auth_two_factor_json_controller = async ({
  AppNameCamel: _AppNameCamel,
  ApiNameCamel,
  ApiNameSnake,
  AppDir,
  AppNameSnake,
}: ApiAppData) =>
  generateFile(
    {
      dir: join(
        AppDir || "",
        `${AppNameSnake}_${ApiNameSnake}/lib/${AppNameSnake}_${ApiNameSnake}/controllers`,
      ),
      filename: "two_factor_json_controller.ex",
      content: `defmodule ${ApiNameCamel}.TwoFactorJSONController do
  @moduledoc """
  Finishes a password sign-in that needs a second factor.

  ## Examples

      post("/users/log_in/two_factor", TwoFactorJSONController, :create)
      post("/users/log_in/two_factor/email", TwoFactorJSONController, :send_code)
      post("/users/log_in/two_factor/totp", TwoFactorJSONController, :new_totp)

  When two-factor is required and the user has no method it accepts, the challenge says
  \`setup_required\`: the user scans a new authenticator secret (new_totp) and signs in with
  method "totp_setup", that secret and a code from it.

  The bodies are built inline and declared in __openapi__/0 for mix swagger.update.
  """
  use ${ApiNameCamel}, :controller
  use ImmSpecNSwag.DeclareAuth

  alias ${ApiNameCamel}.Accounts.{Recovery, SignInLockout, TwoFactor, User}
  alias ${ApiNameCamel}.ApiSchemas
  alias ${ApiNameCamel}.UserSessionJSONController

  alias ImmSpecNSwag.ImmErrorBody, as: ErrorBody

  @doc false
  def __openapi__,
    do: %{
      create: %{
        request: %{
          type: "object",
          required: ~w(challenge method code),
          properties: %{
            challenge: %{type: "string", description: "The challenge from the password sign-in"},
            method: %{type: "string", enum: ["totp", "email", "totp_setup"]},
            code: %{type: "string"},
            secret: %{type: "string", description: "The new authenticator secret (totp_setup)"}
          }
        },
        responses: %{
          200 => ApiSchemas.signed_in() |> put_in([:properties, :recovery_codes], ApiSchemas.recovery_codes()),
          403 => ApiSchemas.user_locked()
        }
      },
      new_totp: %{
        request: %{
          type: "object",
          required: ["challenge"],
          properties: %{challenge: %{type: "string"}}
        },
        responses: %{
          200 => %{
            type: "object",
            required: ~w(secret uri),
            properties: %{secret: %{type: "string"}, uri: %{type: "string"}}
          }
        }
      },
      send_code: %{
        request: %{type: "object", required: ["challenge"], properties: %{challenge: %{type: "string"}}},
        responses: %{200 => ApiSchemas.status("sent")}
      }
    }

  @doc "POST /api/users/log_in/two_factor/totp: a new authenticator secret for a sign-in that must set one up."
  @auth :public
  def new_totp(conn, %{"challenge" => challenge}) do
    with {:ok, user} <- TwoFactor.challenged_user(challenge),
         true <- setting_up?(user) || {:error, :setup_not_required},
         :ok <- unlocked(user) do
      %{secret: secret} = TwoFactor.new_totp()
      json(conn, ${ApiNameCamel}.ResponseBodies.totp_setup(secret, TwoFactor.totp_uri(user, secret)))
    else
      {:user_locked, user} -> UserSessionJSONController.user_locked(conn, user)
      {:error, reason} -> error(conn, reason)
    end
  end

  defp setting_up?(user),
    do: TwoFactor.setup_required?(user) and not TwoFactor.email_unverified?(user)

  defp unlocked(%User{locked_at: nil}), do: :ok
  defp unlocked(user), do: {:user_locked, user}

  @doc "POST /api/users/log_in/two_factor/email: emails a sign-in code for the pending sign-in challenge."
  @auth :public
  def send_code(conn, %{"challenge" => challenge}) do
    with {:ok, user} <- TwoFactor.challenged_user(challenge),
         true <- "email" in TwoFactor.challenge_methods(user) || {:error, :method_not_enabled} do
      TwoFactor.deliver_email_code(user)
      json(conn, ${ApiNameCamel}.ResponseBodies.status("sent"))
    else
      {:error, reason} -> error(conn, reason)
    end
  end

  @doc """
  POST /api/users/log_in/two_factor: checks the second-factor code for the challenge and answers the signed-in user.

  A sign-up that had to verify its email gets its recovery codes in this response, once.
  """
  @auth :public
  def create(conn, %{"challenge" => challenge, "method" => method, "code" => code} = params) do
    with {:ok, user} <- TwoFactor.challenged_user(challenge),
         lock_keys = SignInLockout.keys(user.email, conn.remote_ip),
         false <- SignInLockout.locked?(lock_keys),
         verifying_email = TwoFactor.email_unverified?(user),
         {:ok, user} <- verify(user, method, code, params["secret"], lock_keys),
         {:ok, user} <-
           if(method == "email", do: TwoFactor.confirm_email(user), else: {:ok, user}),
         :ok <- unlocked(user) do
      sign_in_or_set_up(conn, user, verifying_email)
    else
      {:user_locked, user} -> UserSessionJSONController.user_locked(conn, user)
      {:error, reason} -> error(conn, reason)
      true -> error(conn, :locked)
    end
  end

  def create(conn, _params), do: error(conn, :invalid_request)

  defp sign_in_or_set_up(conn, user, verifying_email) do
    extra = first_sign_in_extras(user, verifying_email)

    case TwoFactor.setup_required?(user) do
      true -> json(conn, ${ApiNameCamel}.ResponseBodies.two_factor(TwoFactor.challenge_payload(user), extra))
      false -> UserSessionJSONController.signed_in(conn, user, %{}, extra)
    end
  end

  defp first_sign_in_extras(user, true), do: %{recovery_codes: Recovery.issue(user)}
  defp first_sign_in_extras(_user, false), do: %{}

  defp verify(user, method, code, secret, lock_keys) do
    with {:error, reason} <- check(user, method, code, secret) do
      SignInLockout.failed(lock_keys)
      {:error, reason}
    end
  end

  defp check(user, "totp_setup", code, secret) do
    with true <- setting_up?(user) || {:error, :method_not_enabled},
         :ok <- unlocked(user),
         do: TwoFactor.enable_totp(user, secret, code)
  end

  defp check(user, method, code, _secret), do: TwoFactor.verify(user, method, code)

  defp error(conn, :locked), do: UserSessionJSONController.locked(conn)

  defp error(conn, reason),
    do: conn |> put_status(:unauthorized) |> json(ErrorBody.error(to_string(reason)))
end
`,
    },
    "add_auth_two_factor_json_controller",
  );

const add_auth_account_security_test = async ({
  ApiNameCamel,
  ApiNameSnake,
  AppDir,
  AppNameCamel,
  AppNameSnake,
}: ApiAppData) =>
  generateFile(
    {
      dir: join(
        AppDir || "",
        `${AppNameSnake}_${ApiNameSnake}/test/${AppNameSnake}_${ApiNameSnake}`,
      ),
      filename: "account_security_test.exs",
      content: `defmodule ${ApiNameCamel}.AccountSecurityTest do
  use ${ApiNameCamel}.ConnCase, async: false

  alias Ecto.Adapters.SQL.Sandbox
  alias Ithibati.Identity.{RecoveryCodes, Sessions}

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.User

  alias ${AppNameCamel}.AuthRepo, as: Repo

  @password "correct horse battery"

  setup do
    :ok = Sandbox.checkout(Repo)
    ${ApiNameCamel}.IthibatiHelpers.claim_instance!()
    {:ok, user} = Accounts.register_user(%{email: "user#{System.unique_integer([:positive])}@example.com", password: @password})
    {:ok, user: user}
  end

  defp api(user) do
    token = user |> Sessions.generate_session_token() |> Base.url_encode64()
    put_req_header(build_conn(), "authorization", "Bearer " <> token)
  end

  defp log_in(user, password \\\\ @password),
    do: build_conn() |> post("/api/users/log_in", %{email: user.email, password: password})

  defp code_from_swoosh_test_email do
    assert_received {:email, %{subject: "Your sign-in code", text_body: body}}
    [code] = Regex.run(~r/\\b\\d{6}\\b/, body)
    code
  end

  defp enable_totp(user) do
    %{"secret" => secret} = user |> api() |> post("/api/users/security/totp") |> json_response(200)
    code = secret |> Base.decode32!(padding: false) |> NimbleTOTP.verification_code()
    user |> api() |> put("/api/users/security/totp", %{secret: secret, code: code}) |> json_response(200)
    secret
  end

  defp require_two_factor(user),
    do: user |> api() |> put("/api/users/security", %{two_factor_enabled: true}) |> json_response(200)

  describe "registration" do
    test "password registration returns recovery codes once" do
      %{"recovery_codes" => codes} =
        build_conn()
        |> post("/api/users/register", %{email: "new@example.com", password: @password})
        |> signed_in_response(201)

      assert length(codes) == 12
      assert RecoveryCodes.remaining(Accounts.get_user_by_email("new@example.com")) == 12
    end
  end

  describe "two-factor settings" do
    test "the requirement needs at least one method", %{user: user} do
      assert %{"error" => "no_methods"} =
               user |> api() |> put("/api/users/security", %{two_factor_enabled: true}) |> json_response(422)
    end

    test "an authenticator app is only stored after a matching code", %{user: user} do
      %{"secret" => secret, "uri" => uri} = user |> api() |> post("/api/users/security/totp") |> json_response(200)
      assert uri =~ "otpauth://totp/"

      assert %{"error" => "invalid_code"} =
               user |> api() |> put("/api/users/security/totp", %{secret: secret, code: "000000"}) |> json_response(422)

      enable_totp(user)
      assert %{"data" => %{"totp_enabled" => true, "methods" => ["totp"]}} = user |> api() |> get("/api/users/security") |> json_response(200)
    end

    test "email codes are enabled with an emailed code", %{user: user} do
      user |> api() |> post("/api/users/security/email") |> json_response(200)

      assert %{"data" => %{"email_otp_enabled" => true}} =
               user |> api() |> put("/api/users/security/email", %{code: code_from_swoosh_test_email()}) |> json_response(200)
    end

    test "removing the last method turns the requirement off", %{user: user} do
      enable_totp(user)
      require_two_factor(user)

      assert %{"data" => %{"two_factor_enabled" => false, "methods" => []}} =
               user |> api() |> delete("/api/users/security/totp") |> json_response(200)
    end
  end

  describe "password sign-in with two factors" do
    test "without the requirement a password signs straight in", %{user: user} do
      enable_totp(user)
      assert %{} = user |> log_in() |> signed_in_response(200)
    end

    test "an authenticator code completes the sign-in once", %{user: user} do
      secret = enable_totp(user)
      require_two_factor(user)
      code = secret |> Base.decode32!(padding: false) |> NimbleTOTP.verification_code()

      %{"two_factor" => %{"challenge" => challenge, "methods" => ["totp"]}} = user |> log_in() |> json_response(200)

      refute user |> log_in() |> access_cookie()

      finish = fn -> build_conn() |> post("/api/users/log_in/two_factor", %{challenge: challenge, method: "totp", code: code}) end

      assert %{"data" => %{"email" => _}} = finish.() |> signed_in_response(200)
      assert %{"error" => "invalid_code"} = finish.() |> json_response(401)
    end

    test "an emailed code completes the sign-in", %{user: user} do
      user |> api() |> post("/api/users/security/email")
      user |> api() |> put("/api/users/security/email", %{code: code_from_swoosh_test_email()})
      require_two_factor(user)

      %{"two_factor" => %{"challenge" => challenge}} = user |> log_in() |> json_response(200)
      build_conn() |> post("/api/users/log_in/two_factor/email", %{challenge: challenge}) |> json_response(200)

      assert %{} =
               build_conn()
               |> post("/api/users/log_in/two_factor", %{challenge: challenge, method: "email", code: code_from_swoosh_test_email()})
               |> signed_in_response(200)
    end

    test "a forged challenge is rejected" do
      assert %{"error" => "invalid_challenge"} =
               build_conn()
               |> post("/api/users/log_in/two_factor", %{challenge: "forged", method: "totp", code: "123456"})
               |> json_response(401)
    end
  end

  describe "passwords" do
    test "a reset link is emailed and sets a new password", %{user: user} do
      build_conn() |> put_req_header("origin", "http://localhost:4002") |> post("/api/users/reset_password", %{email: user.email}) |> json_response(200)
      assert_received {:email, %{text_body: body}}
      [_, token] = Regex.run(~r{http://localhost:4002/\\?reset=(\\S+)}, body)

      build_conn()
      |> put("/api/users/reset_password/#{token}", %{password: "a brand new password", password_confirmation: "a brand new password"})
      |> json_response(200)

      assert %{} = user |> log_in("a brand new password") |> signed_in_response(200)
    end

    test "an unknown email answers the same and sends nothing" do
      assert %{"status" => "sent"} = build_conn() |> post("/api/users/reset_password", %{email: "nobody@example.com"}) |> json_response(200)
      refute_received {:email, _}
    end

    test "changing the password needs the current one", %{user: user} do
      params = %{password: "another long password", password_confirmation: "another long password"}
      assert %{"errors" => %{"current_password" => _}} = user |> api() |> put("/api/users/password", Map.put(params, :current_password, "wrong")) |> json_response(422)
      assert %{"status" => "updated"} = user |> api() |> put("/api/users/password", Map.put(params, :current_password, @password)) |> json_response(200)
    end

    test "a passkey-only account sets its first password" do
      user = Repo.insert!(%User{email: "passkey#{System.unique_integer([:positive])}@example.com"})

      assert %{"status" => "updated"} =
               user |> api() |> put("/api/users/password", %{password: "first long password", password_confirmation: "first long password"}) |> json_response(200)

      assert %{} = user |> log_in("first long password") |> signed_in_response(200)
    end
  end
end
`,
    },
    "add_auth_account_security_test",
  );

const add_auth_fake_auth_server_content = ({
  AppNameCamel,
}: Partial<ApiAppData>) => `import "@ant-design/v5-patch-for-react-19";
import React from "react";
import { Provider } from "react-redux";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { setUserdata } from "@state/User";
import { ${AppNameCamel}Store } from "../store";

type Handler = (body: any) => [number, object] | object;
type Routes = Record<string, Handler>;

/** Fakes the auth app: routes are "METHOD /path" (/api is dropped, /auth kept), answering JSON. Email is never sent; tests assert on the requests the UI made instead. */
export const fakeAuthServer = (routes: Routes) => {
  const calls: { route: string; body: any }[] = [],
    fetchMock = vi.fn(async (url: string | URL, init: RequestInit = {}) => {
      const route = \`\${init.method || "GET"} \${new URL(String(url)).pathname.replace(/^\\/api/, "")}\`,
        body = init.body ? JSON.parse(String(init.body)) : undefined,
        answer = routes[route]?.(body) ?? [404, { error: "not_found" }],
        [status, json] = Array.isArray(answer) ? answer : [200, answer];
      calls.push({ route, body });
      return new Response(JSON.stringify(json), {
        status,
        headers: { "content-type": "application/json" },
      });
    });
  vi.stubGlobal("fetch", fetchMock);
  return { calls, called: (route: string) => calls.filter((call) => call.route === route) };
};

/** antd reads these browser APIs that jsdom lacks. */
export const stubBrowser = () => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: false,
      media: query,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
};

export const renderWithStore = (ui: React.ReactElement) => render(<Provider store={${AppNameCamel}Store}>{ui}</Provider>);

/** Forgets the user an earlier test signed in; the store is shared. */
export const signOut = () => ${AppNameCamel}Store.dispatch(setUserdata(null as any));

/** Types why into the open reason dialog and confirms it. */
export const giveReason = async (reason = "For a test") => {
  await userEvent.type(await screen.findByRole("textbox", { name: /^Reason/ }), reason);
  await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
};

export const security = (overrides = {}) => ({
  data: {
    two_factor_enabled: false,
    methods: [],
    totp_enabled: false,
    email_otp_enabled: false,
    email_available: true,
    required_by_server: false,
    required_by_account: false,
    email_codes_allowed: true,
    setup_required: false,
    has_password: true,
    recovery_codes_remaining: 12,
    ...overrides,
  },
});
`;

/** One UI's fake auth app for its vitest run; add_auth_to_ui calls this for every UI, including ones added later. */
const add_auth_fake_auth_server = async (
  uiDir: string,
  { AppNameCamel }: Pick<ApiAppData, "AppNameCamel">,
) =>
  generateFile(
    {
      dir: join(uiDir, "src/test"),
      filename: "fakeAuthServer.tsx",
      content: add_auth_fake_auth_server_content({ AppNameCamel }),
    },
    "add_auth_fake_auth_server",
  );

/** Account page: change email, verified first while require_2fa is on */
const add_auth_email_panel = async ({
  AppNameCamel: _AppNameCamel,
  AppNameSnake: _AppNameSnake,
  AuthAccountUiDir,
}: ApiAppData) =>
  generateFile(
    {
      dir: AuthAccountUiDir,
      filename: "EmailPanel.tsx",
      content: `/**
 * Account modal panel: changes the user's email, with a code sent to the new address when
 * verification is required.
 *
 * @module components/auth/account/EmailPanel
 * @example
 * \`\`\`tsx
 * import { EmailPanel } from "@components/auth/account/EmailPanel";
 * <EmailPanel />;
 * \`\`\`
 */
import React, { useState } from "react";
import { Button, Form, Input, Space, message } from "antd";
import { MailOutlined } from "@ant-design/icons";
import { useDispatch } from "react-redux";
import type { Dispatch } from "redux";
import { requestCurrentUser } from "../../../requests/User";
import {
  confirmEmailChange,
  requestEmailChange,
} from "../../../requests/Account";
import { PanelHeader, attempt, type PanelProps } from "./panel";

/** Every account has an email. With require_2fa on the server, a new one is verified first. */
export const EmailPanel: React.FC<PanelProps> = ({ email, security }) => {
  const dispatch = useDispatch<Dispatch>(),
    [form] = Form.useForm(),
    [pending, setPending] = useState<string | null>(null),
    [code, setCode] = useState(""),
    changed = (next: string) => {
      message.success(\`Your email is now \${next}\`);
      setPending(null);
      setCode("");
      form.resetFields();
      return requestCurrentUser(dispatch);
    },
    request = ({ email: next }: { email: string }) =>
      attempt(requestEmailChange(next)).then((res): unknown => {
        if (res.status !== "verify") return changed(res.email);
        setPending(res.email);
        return message.success(\`Code sent to \${res.email}\`);
      }),
    confirm = () =>
      pending && attempt(confirmEmailChange(pending, code)).then((res) => changed(res.email));

  return (
    <>
      <PanelHeader title="Email">
        Your account email is <strong>{email}</strong>. It is where sign-in
        codes and password resets go.
        {security?.required_by_server &&
          " A new email is verified with a code before it is saved."}
      </PanelHeader>
      {pending ? (
        <Space direction="vertical">
          <span>Enter the code we sent to {pending}.</span>
          <Space.Compact>
            <Input
              placeholder="123456"
              inputMode="numeric"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.trim())}
              onPressEnter={confirm}
              data-testid="email-change-code"
            />
            <Button
              type="primary"
              onClick={confirm}
              disabled={code.length !== 6}
            >
              Verify and save
            </Button>
          </Space.Compact>
          <Button type="link" onClick={() => setPending(null)}>
            Use a different email
          </Button>
        </Space>
      ) : (
        <Form form={form} layout="vertical" onFinish={request}>
          <Form.Item
            name="email"
            label="New email"
            rules={[
              { required: true, message: "Enter an email" },
              { type: "email", message: "Enter a valid email" },
            ]}
          >
            <Input prefix={<MailOutlined />} placeholder="you@example.com" />
          </Form.Item>
          <Button type="primary" htmlType="submit">
            {security?.required_by_server ? "Send code" : "Change email"}
          </Button>
        </Form>
      )}
    </>
  );
};
`,
    },
    "add_auth_email_panel",
  );

/** Account page: linked OAuth accounts, several per provider */
const add_auth_connected_accounts_panel = async ({
  AppNameCamel: _AppNameCamel,
  AppNameSnake: _AppNameSnake,
  AuthAccountUiDir,
}: ApiAppData) =>
  generateFile(
    {
      dir: AuthAccountUiDir,
      filename: "ConnectedAccountsPanel.tsx",
      content: `/**
 * Account modal panel: lists, links and unlinks the user's OAuth accounts.
 *
 * @module components/auth/account/ConnectedAccountsPanel
 * @example
 * \`\`\`tsx
 * import { ConnectedAccountsPanel } from "@components/auth/account/ConnectedAccountsPanel";
 * <ConnectedAccountsPanel />;
 * \`\`\`
 */
import React, { useCallback, useEffect, useState } from "react";
import { Button, List, Popconfirm, Typography, message } from "antd";
import {
  listOAuthAccounts,
  oauthLinkToken,
  unlinkOAuthAccount,
  type OAuthAccount,
} from "../../../requests/Account";
import {
  AUTH_URL,
  initiateOAuth,
  requestOAuthProviders,
  type OAuthProvider,
} from "../../../requests/User";
import { OAuthButtons } from "../OAuthButtons";
import { PanelHeader, attempt, type PanelProps } from "./panel";

const AUTH_ORIGIN = new URL(AUTH_URL).origin;

/** OAuth accounts linked to this user: several are allowed, even from one provider. */
export const ConnectedAccountsPanel: React.FC<PanelProps> = () => {
  const [accounts, setAccounts] = useState<OAuthAccount[]>([]),
    [providers, setProviders] = useState<OAuthProvider[]>([]),
    load = useCallback(() => attempt(listOAuthAccounts()).then(setAccounts), []),
    connect = (provider: string) =>
      attempt(oauthLinkToken()).then((token) => initiateOAuth(provider, undefined, token)),
    remove = (id: string) =>
      attempt(unlinkOAuthAccount(id)).then(() => {
        message.success("Account removed");
        return load();
      }),
    label = (name: string) => providers.find((p) => p.name === name)?.label || name;

  useEffect(() => {
    load();
    requestOAuthProviders().then(setProviders);
  }, [load]);

  /** The OAuth popup reports back once the provider account is linked */
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== AUTH_ORIGIN) return;
      if (event.data?.type === "oauth_linked") {
        message.success(\`\${event.data.provider} account connected\`);
        load();
      }
      if (event.data?.type === "oauth_error") message.error(event.data.error);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [load]);

  return (
    <>
      <PanelHeader title="Connected accounts">
        Sign in with any of these. You can connect more than one, even from the
        same provider.
      </PanelHeader>
      <List
        className="account-list"
        locale={{ emptyText: "No connected accounts yet" }}
        dataSource={accounts}
        renderItem={(account) => (
          <List.Item
            actions={[
              <Popconfirm
                key="remove"
                title={\`Remove this \${label(account.provider)} account?\`}
                description="You can no longer sign in with it."
                onConfirm={() => remove(account.id)}
              >
                <Button size="small" danger>
                  Remove
                </Button>
              </Popconfirm>,
            ]}
          >
            <List.Item.Meta
              title={label(account.provider)}
              description={
                <Typography.Text type="secondary">
                  {account.provider_email || "No email shared"} · connected{" "}
                  {new Date(account.inserted_at).toLocaleDateString()}
                </Typography.Text>
              }
            />
          </List.Item>
        )}
      />
      {providers.length > 0 ? (
        <section className="account-connect">
          <Typography.Text strong>Connect another account</Typography.Text>
          <OAuthButtons onSelect={connect} showPrivacy />
        </section>
      ) : (
        <Typography.Paragraph type="secondary">
          No sign-in providers are set up on this server yet
          (config/&lt;env&gt;/external_service_keys/oauth.exs).
        </Typography.Paragraph>
      )}
    </>
  );
};
`,
    },
    "add_auth_connected_accounts_panel",
  );

/** OAuth sign-up chooses the account email before it is created */
const add_auth_oauth_signup_modal = async ({
  LibDir,
  AppNameCamel: _AppNameCamel,
  AppNameSnake: _AppNameSnake,
}: ApiAppData) =>
  generateFile(
    {
      dir: join(LibDir || "", "lib/typescript/components/auth"),
      filename: "OAuthSignupModal.tsx",
      content: `/**
 * Finishes an OAuth sign-up whose provider gave no verified email: asks for one and confirms it
 * with a code.
 *
 * @module components/auth/OAuthSignupModal
 * @example
 * \`\`\`tsx
 * import { OAuthSignupModal } from "@components/auth/OAuthSignupModal";
 * <OAuthSignupModal signup={oauthSignup} onCancel={() => setOAuthSignup(null)} />;
 * \`\`\`
 */
import React, { useEffect, useState } from "react";
import { Button, Form, Input, Space, Typography, message } from "antd";
import { MailOutlined, SafetyOutlined } from "@ant-design/icons";
import { useDispatch } from "react-redux";
import type { Dispatch } from "redux";
import {
  completeOAuthSignup,
  sendOAuthSignupCode,
} from "../../requests/Account";
import { AuthModal } from "./AuthModal";
import { showRecoveryCodes } from "./RecoveryCodes";

/** What the OAuth popup hands over when the provider account is new */
export type OAuthSignup = {
  pending: string;
  email: string | null;
  provider: string;
  verify: boolean;
};

export interface OAuthSignupModalProps {
  signup: OAuthSignup | null;
  onCancel: () => void;
}

/** A new OAuth sign-up chooses the account's email before the account is created. It can differ from the provider's. With require_2fa on the server, it is verified with a code. */
export const OAuthSignupModal: React.FC<OAuthSignupModalProps> = ({
  signup,
  onCancel,
}) => {
  const dispatch = useDispatch<Dispatch>(),
    [form] = Form.useForm(),
    [sentTo, setSentTo] = useState<string | null>(null),
    fail = (e: Error) => message.error(e.message),
    sendCode = (email: string) =>
      sendOAuthSignupCode(signup!.pending, email)
        .then(() => {
          setSentTo(email);
          message.success(\`Code sent to \${email}\`);
        })
        .catch(fail),
    create = ({ email, code }: { email: string; code?: string }) =>
      signup!.verify && sentTo !== email
        ? sendCode(email)
        : completeOAuthSignup(
            signup!.pending,
            email,
            code,
          )(dispatch)
            .then((res) => {
              message.success("Account created");
              onCancel();
              showRecoveryCodes(res.recovery_codes);
            })
            .catch(fail);

  useEffect(() => {
    form.setFieldsValue({ email: signup?.email || "", code: "" });
    setSentTo(null);
  }, [signup, form]);

  if (!signup) return null;

  return (
    <AuthModal title="Choose your email" visible onCancel={onCancel}>
      <Typography.Paragraph type="secondary">
        You're signing up with {signup.provider}. Choose the email for your
        account; it doesn't have to match your {signup.provider} email.
      </Typography.Paragraph>
      <Form form={form} onFinish={create} layout="vertical" requiredMark={false}>
        <Form.Item
          name="email"
          rules={[
            { required: true, message: "Enter an email" },
            { type: "email", message: "Enter a valid email" },
          ]}
        >
          <Input
            prefix={<MailOutlined />}
            placeholder="Email"
            autoComplete="email"
          />
        </Form.Item>
        {signup.verify && sentTo && (
          <Form.Item
            name="code"
            extra={\`Enter the code we sent to \${sentTo}.\`}
            rules={[{ required: true, len: 6, message: "Enter the 6 digit code" }]}
          >
            <Input
              prefix={<SafetyOutlined />}
              placeholder="123456"
              inputMode="numeric"
              maxLength={6}
            />
          </Form.Item>
        )}
        <Space direction="vertical" style={{ width: "100%" }}>
          <Button type="primary" htmlType="submit" block>
            {signup.verify && !sentTo ? "Send code" : "Create account"}
          </Button>
        </Space>
      </Form>
    </AuthModal>
  );
};
`,
    },
    "add_auth_oauth_signup_modal",
  );

/** Tests for require_2fa, email change and OAuth accounts */
const add_auth_account_identity_test = async ({
  AppDir,
  AppNameCamel,
  AppNameSnake,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) =>
  generateFile(
    {
      dir: join(
        AppDir || "",
        `${AppNameSnake}_${ApiNameSnake}/test/${AppNameSnake}_${ApiNameSnake}`,
      ),
      filename: "account_identity_test.exs",
      content: `defmodule ${ApiNameCamel}.AccountIdentityTest do
  @moduledoc "require_2fa, changing email, and OAuth accounts (sign-up, linking, removing)."
  use ${ApiNameCamel}.ConnCase, async: false

  import ${ApiNameCamel}.AuthTestHelpers, only: [by: 1]

  alias Ecto.Adapters.SQL.Sandbox
  alias Ithibati.Identity.Sessions

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.{Account, OAuthAccounts, TwoFactor, User}

  alias ${AppNameCamel}.AuthRepo, as: Repo

  @password "correct horse battery"

  setup do
    :ok = Sandbox.checkout(Repo)
    ${ApiNameCamel}.IthibatiHelpers.claim_instance!()
    on_exit(fn ->
      Application.put_env(:${AppNameSnake}, :require_2fa, false)
      Application.delete_env(:${AppNameSnake}, :recovery_code_count)
    end)
    {:ok, user} = Accounts.register_user(%{email: unique_email(), password: @password})
    {:ok, user: user}
  end

  defp unique_email, do: "user#{System.unique_integer([:positive])}@example.com"
  defp require_2fa(on), do: Application.put_env(:${AppNameSnake}, :require_2fa, on)

  defp api(user) do
    token = user |> Sessions.generate_session_token() |> Base.url_encode64()
    put_req_header(build_conn(), "authorization", "Bearer " <> token)
  end

  defp log_in(user),
    do: build_conn() |> post("/api/users/log_in", %{email: user.email, password: @password})

  defp emailed_code(subject) do
    assert_received {:email, %{subject: ^subject, text_body: body}}
    [code] = Regex.run(~r/\\b\\d{6}\\b/, latest_email_body(subject, body))
    code
  end

  defp latest_email_body(subject, body) do
    receive do
      {:email, %{subject: ^subject, text_body: newer}} -> latest_email_body(subject, newer)
    after
      0 -> body
    end
  end

  defp provider_callback_profile_and_tokens(id, email \\\\ nil),
    do:
      {%{"id" => id, "email" => email}, %{"access_token" => "token-#{id}", "expires_in" => 3600}}

  defp account(owner, parent \\\\ nil, require_2fa \\\\ false),
    do:
      %Account{}
      |> Account.changeset(%{
        name: "Account #{System.unique_integer([:positive])}",
        owner_id: owner.id,
        parent_account_id: parent && parent.id,
        require_2fa: require_2fa
      })
      |> Repo.insert!()

  defp other_user do
    {:ok, other} = Accounts.register_user(%{email: unique_email(), password: @password})
    other
  end

  describe "account require_2fa" do
    test "an account that requires it locks its owner's two-factor on", %{user: user} do
      account(user, nil, true)

      assert %{"data" => status} =
               user |> api() |> get("/api/users/security") |> json_response(200)

      assert %{
               "two_factor_enabled" => true,
               "email_otp_enabled" => true,
               "required_by_server" => false,
               "required_by_account" => true
             } = status

      assert %{"error" => "required_by_account"} =
               user
               |> api()
               |> put("/api/users/security", %{two_factor_enabled: false})
               |> json_response(422)

      assert %{"error" => "required_by_account"} =
               user |> api() |> delete("/api/users/security/email") |> json_response(422)

      assert %{"two_factor" => %{"methods" => ["email"]}} =
               user |> log_in() |> json_response(200)
    end

    test "a parent account that requires it covers the owners of every account below", %{
      user: user
    } do
      top = account(other_user(), nil, true)
      middle = account(other_user(), top)
      account(user, middle)

      assert TwoFactor.enforced_by(user) == :required_by_account
      assert {:error, :required_by_account} = TwoFactor.set_required(user, false)
    end

    test "an account below one that requires it does not cover the accounts above", %{
      user: user
    } do
      top = account(user)
      account(other_user(), top, true)

      assert TwoFactor.enforced_by(user) == nil
    end

    test "the server wins: while it requires two-factor, accounts are not the reason", %{
      user: user
    } do
      account(user, nil, true)
      require_2fa(true)

      assert TwoFactor.enforced_by(user) == :required_by_server
      assert %{required_by_server: true, required_by_account: false} = TwoFactor.status(user)
    end

    test "with nothing above requiring it, the user can turn two-factor on and off", %{
      user: user
    } do
      account(user)
      {:ok, user} = user |> Ecto.Changeset.change(email_otp_enabled_at: DateTime.utc_now(:second)) |> Repo.update()

      assert {:ok, user} = TwoFactor.set_required(user, true)
      assert TwoFactor.required?(user)
      assert {:ok, user} = TwoFactor.set_required(user, false)
      refute TwoFactor.required?(user)
    end

    test "only the owner of an account or of one above it can set require_2fa", %{user: user} do
      top = account(user)
      below = account(other_user(), top)
      above = account(other_user())
      mine = account(user, above)

      assert {:ok, %Account{require_2fa: true}} = TwoFactor.set_account_required(below, true, by(user))
      assert {:ok, %Account{require_2fa: true}} = TwoFactor.set_account_required(mine, true, by(user))
      assert {:error, :forbidden} = TwoFactor.set_account_required(above, true, by(user))
    end

    test "PUT /api/accounts/:id/require_2fa: the owner turns it on, the owner of an account below cannot",
         %{user: user} do
      mine = account(user)
      below_owner = other_user()
      account(below_owner, mine)

      assert %{"error" => "forbidden"} =
               below_owner
               |> api()
               |> put("/api/accounts/#{mine.id}/require_2fa", %{require_2fa: true})
               |> json_response(403)

      assert %{"data" => %{"id" => id, "require_2fa" => true}} =
               user
               |> api()
               |> put("/api/accounts/#{mine.id}/require_2fa", %{require_2fa: true, reason: "New rules"})
               |> json_response(200)

      assert id == mine.id
      assert TwoFactor.enforced_by(below_owner) == :required_by_account

      assert %{"error" => "not_found"} =
               user
               |> api()
               |> put("/api/accounts/#{Ecto.UUID.generate()}/require_2fa", %{require_2fa: true})
               |> json_response(404)
    end
  end

  describe "require_2fa" do
    test "off: an account without methods signs in with just a password", %{user: user} do
      assert %{} = user |> log_in() |> signed_in_response(200)
    end

    test "on: every account has email codes on and the requirement locked", %{user: user} do
      require_2fa(true)

      assert %{"data" => status} =
               user |> api() |> get("/api/users/security") |> json_response(200)

      assert %{
               "email_otp_enabled" => true,
               "two_factor_enabled" => true,
               "required_by_server" => true
             } = status

      assert status["methods"] == ["email"]

      assert %{"error" => "required_by_server"} =
               user
               |> api()
               |> put("/api/users/security", %{two_factor_enabled: false})
               |> json_response(422)

      assert %{"error" => "required_by_server"} =
               user |> api() |> delete("/api/users/security/email") |> json_response(422)
    end

    test "on: password sign-in asks for a code even if the user never set one up", %{user: user} do
      require_2fa(true)

      assert %{"two_factor" => %{"challenge" => challenge, "methods" => ["email"]}} =
               user |> log_in() |> json_response(200)

      build_conn()
      |> post("/api/users/log_in/two_factor/email", %{challenge: challenge})
      |> json_response(200)

      code = emailed_code("Your sign-in code")

      assert %{} =
               build_conn()
               |> post("/api/users/log_in/two_factor", %{
                 challenge: challenge,
                 method: "email",
                 code: code
               })
               |> signed_in_response(200)
    end

    test "turning it off restores the account's own settings", %{user: user} do
      require_2fa(true)
      assert %{"two_factor" => _} = user |> log_in() |> json_response(200)

      require_2fa(false)
      assert %{} = user |> log_in() |> signed_in_response(200)

      assert %{"data" => %{"email_otp_enabled" => false}} =
               user |> api() |> get("/api/users/security") |> json_response(200)
    end
  end

  describe "changing email" do
    test "off: the new email is saved right away", %{user: user} do
      new = unique_email()

      assert %{"status" => "changed", "email" => ^new} =
               user |> api() |> post("/api/users/email", %{email: new}) |> json_response(200)

      assert Repo.get!(User, user.id).email == new
    end

    test "on: the new email is saved only after its code comes back", %{user: user} do
      require_2fa(true)
      new = unique_email()

      assert %{"status" => "verify"} =
               user |> api() |> post("/api/users/email", %{email: new}) |> json_response(200)

      assert Repo.get!(User, user.id).email == user.email
      code = emailed_code("Verify your email")

      assert %{"error" => "invalid_code"} =
               user
               |> api()
               |> put("/api/users/email", %{email: new, code: "000000"})
               |> json_response(422)

      assert %{"status" => "changed"} =
               user
               |> api()
               |> put("/api/users/email", %{email: new, code: code})
               |> json_response(200)

      assert %User{email: ^new, confirmed_at: %DateTime{}} = Repo.get!(User, user.id)
    end

    test "an email is always required and must be free", %{user: user} do
      {:ok, other} = Accounts.register_user(%{email: unique_email(), password: @password})

      assert %{"errors" => %{"email" => _}} =
               user |> api() |> post("/api/users/email", %{email: ""}) |> json_response(422)

      assert %{"errors" => %{"email" => _}} =
               user
               |> api()
               |> post("/api/users/email", %{email: other.email})
               |> json_response(422)
    end
  end

  describe "OAuth sign-up" do
    test "the account uses the email the person chose, not the provider's" do
      {profile, tokens} = provider_callback_profile_and_tokens("gh-1", "someone@provider.example")
      pending = OAuthAccounts.pending(:github, profile, tokens)
      email = unique_email()

      assert %{"data" => %{"email" => ^email}} =
               build_conn()
               |> post("/api/oauth/signup", %{pending: pending, email: email})
               |> signed_in_response(201)

      assert %User{email: ^email} = OAuthAccounts.user_for(:github, "gh-1")
    end

    test "an email is required" do
      {profile, tokens} = provider_callback_profile_and_tokens("gh-2")
      pending = OAuthAccounts.pending(:github, profile, tokens)

      assert %{"errors" => %{"email" => _}} =
               build_conn()
               |> post("/api/oauth/signup", %{pending: pending, email: ""})
               |> json_response(422)
    end

    test "with require_2fa the email is verified before the account exists" do
      require_2fa(true)
      {profile, tokens} = provider_callback_profile_and_tokens("gh-3")
      pending = OAuthAccounts.pending(:github, profile, tokens)
      email = unique_email()

      assert %{"error" => "invalid_code"} =
               build_conn()
               |> post("/api/oauth/signup", %{pending: pending, email: email})
               |> json_response(422)

      assert OAuthAccounts.user_for(:github, "gh-3") == nil

      build_conn()
      |> post("/api/oauth/signup/code", %{pending: pending, email: email})
      |> json_response(200)

      code = emailed_code("Verify your email")

      assert %{} =
               build_conn()
               |> post("/api/oauth/signup", %{pending: pending, email: email, code: code})
               |> signed_in_response(201)
    end

    test "a tampered pending token is refused" do
      assert %{"error" => "expired"} =
               build_conn()
               |> post("/api/oauth/signup", %{pending: "nope", email: unique_email()})
               |> json_response(422)
    end
  end

  describe "linked OAuth accounts" do
    test "a user can link several, including two from one provider, and remove them", %{
      user: user
    } do
      for id <- ["gh-a", "gh-b"] do
        {profile, tokens} = provider_callback_profile_and_tokens(id, "#{id}@provider.example")
        assert {:ok, _} = OAuthAccounts.link(user, :github, profile, tokens)
      end

      {profile, tokens} = provider_callback_profile_and_tokens("g-1")
      assert {:ok, _} = OAuthAccounts.link(user, :google, profile, tokens)

      assert %{"data" => accounts} =
               user |> api() |> get("/api/users/oauth") |> json_response(200)

      assert Enum.map(accounts, & &1["provider"]) == ["github", "github", "google"]
      assert Enum.find(accounts, &(&1["provider_email"] == "gh-a@provider.example"))

      [first | _] = accounts

      assert %{"status" => "removed"} =
               user |> api() |> delete("/api/users/oauth/#{first["id"]}") |> json_response(200)

      assert %{"data" => [_, _]} = user |> api() |> get("/api/users/oauth") |> json_response(200)
    end

    test "a provider account linked to one user cannot be linked to another", %{user: user} do
      {:ok, other} = Accounts.register_user(%{email: unique_email(), password: @password})
      {profile, tokens} = provider_callback_profile_and_tokens("gh-shared")

      assert {:ok, _} = OAuthAccounts.link(user, :github, profile, tokens)

      assert {:error, :linked_to_another_user} =
               OAuthAccounts.link(other, :github, profile, tokens)
    end

    test "a user cannot remove someone else's linked account", %{user: user} do
      {:ok, other} = Accounts.register_user(%{email: unique_email(), password: @password})
      {profile, tokens} = provider_callback_profile_and_tokens("gh-theirs")
      {:ok, token} = OAuthAccounts.link(other, :github, profile, tokens)

      assert user |> api() |> delete("/api/users/oauth/#{token.id}") |> json_response(404)
    end

    test "the link token identifies the signed-in user", %{user: user} do
      assert %{"token" => token} =
               user |> api() |> post("/api/users/oauth/link") |> json_response(200)

      assert {:ok, %User{id: id}} = OAuthAccounts.link_user(token)
      assert id == user.id
    end
  end

  describe "verify email first (require_2fa)" do
    test "password sign-up answers with an email-code challenge, not a session" do
      require_2fa(true)
      email = unique_email()

      assert %{"two_factor" => %{"challenge" => challenge, "methods" => ["email"], "verify_email" => true}} =
               build_conn()
               |> post("/api/users/register", %{user: %{email: email, password: @password}})
               |> json_response(201)

      code = emailed_code("Your sign-in code")

      assert %{"recovery_codes" => codes} =
               build_conn()
               |> post("/api/users/log_in/two_factor", %{challenge: challenge, method: "email", code: code
               })
               |> signed_in_response(200)

      assert length(codes) == 12
      assert %User{confirmed_at: %DateTime{}} = Repo.get_by!(User, email: email)
    end

    test "an unverified account cannot use its authenticator app until the email is verified", %{user: user} do
      require_2fa(true)
      assert %{"two_factor" => %{"methods" => ["email"], "verify_email" => true}} = user |> log_in() |> json_response(200)
      assert emailed_code("Your sign-in code")
    end

    test "off: sign-up signs in straight away" do
      assert %{"recovery_codes" => _} =
               build_conn()
               |> post("/api/users/register", %{
                 user: %{email: unique_email(), password: @password}
               })
               |> signed_in_response(201)
    end
  end

  describe "recovery code count" do
    test "batches follow config :${AppNameSnake}, recovery_code_count" do
      Application.put_env(:${AppNameSnake}, :recovery_code_count, 5)

      assert %{"recovery_codes" => codes} =
               build_conn()
               |> post("/api/users/register", %{user: %{email: unique_email(), password: @password}})
               |> json_response(201)

      assert length(codes) == 5
    end
  end
end
`,
    },
    "add_auth_account_identity_test",
  );

export {
  add_auth_email_panel,
  add_auth_connected_accounts_panel,
  add_auth_oauth_signup_modal,
  add_auth_account_identity_test,
  add_auth_login_modal_test,
  add_auth_reset_password_modal,
  add_auth_account_modal_test,
  add_auth_account_modal,
  add_auth_authenticator_panel,
  add_auth_email_codes_panel,
  add_auth_invitations_panel,
  add_auth_overview_panel,
  add_auth_passkeys_panel,
  add_auth_password_panel,
  add_auth_recovery_codes_panel,
  add_auth_sessions_panel,
  add_auth_two_factor_panel,
  add_auth_account_styles,
  add_auth_panel,
  add_auth_forgot_password_form,
  add_auth_recover_account_form,
  add_auth_two_factor_form,
  add_auth_account_requests,
  add_auth_two_factor,
  add_auth_password_json_controller,
  add_auth_security_json_controller,
  add_auth_two_factor_json_controller,
  add_auth_account_security_test,
  add_auth_fake_auth_server,
};
