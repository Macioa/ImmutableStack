/**
 * Writes the auth React components: user menu, login and register modals, and the auth index.
 *
 * @module generators/add_auth/add_auth_react_components
 * @example
 * ```ts
 * import { add_auth_login_modal } from "@/generators/add_auth/add_auth_react_components";
 * add_auth_login_modal(apiAppData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { ApiAppData } from "../add_api";

const add_auth_user_menu = async ({
  AppDir: _AppDir,
  AppNameSnake: _AppNameSnake,
  LibDir,
  ApiNameSnake: _ApiNameSnake,
}: ApiAppData) => {
  const dir = join(LibDir || "", "lib/typescript/components"),
    filename = "UserMenu.tsx",
    content = `/**
 * The header's user menu: sign in and register when signed out; the account modal and sign out
 * when signed in. The dialogs load in their own chunks after the menu.
 *
 * @module components/UserMenu
 * @example
 * \`\`\`tsx
 * import { UserMenu } from "@components/auth";
 * <UserMenu />;
 * \`\`\`
 */
import React, { lazy, Suspense, useState, useEffect, useCallback } from "react";
import { useSelector, useDispatch } from "react-redux";
import type { Dispatch } from "redux";
import { pipe } from "mincurrypipe";
import {
  Avatar,
  ConfigProvider,
  Dropdown,
  message,
  type MenuProps,
} from "antd";
import { confirmAccount } from "../requests/Account";
import type { OAuthSignup } from "./auth/OAuthSignupModal";
import { selectUserdata, setUserdata } from "../state/User";
import { AUTH_URL, logoutUser, requestCurrentUser } from "../requests/User";
import { authTheme } from "./auth/AuthModal";
import { clearInvite, inviteToken } from "./auth/invite";
import { lockTokenIn } from "./auth/login/LockedNotice";
import { readLock, type Locked } from "../requests/AdminLog";
import "./styles.css";

const LoginModal = lazy(() =>
  import("./auth/LoginModal").then(({ LoginModal }) => ({ default: LoginModal })),
);
const RegisterModal = lazy(() =>
  import("./auth/RegisterModal").then(({ RegisterModal }) => ({ default: RegisterModal })),
);
const ResetPasswordModal = lazy(() =>
  import("./auth/ResetPasswordModal").then(({ ResetPasswordModal }) => ({
    default: ResetPasswordModal,
  })),
);
const OAuthSignupModal = lazy(() =>
  import("./auth/OAuthSignupModal").then(({ OAuthSignupModal }) => ({ default: OAuthSignupModal })),
);
const JoinAccountModal = lazy(() =>
  import("./auth/JoinAccountModal").then(({ JoinAccountModal }) => ({ default: JoinAccountModal })),
);
const AccountModal = lazy(() =>
  import("./auth/account/AccountModal").then(({ AccountModal }) => ({ default: AccountModal })),
);

/** Gradient person glyph in the theme colors (imm-stop-* / imm-stroke-* in styles.css); the signed-in glow comes from .user-menu-avatar.signed-in */
const NeonUserIcon: React.FC = () => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="neonGradient" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" className="imm-stop-1" />
        <stop offset="50%" className="imm-stop-2" />
        <stop offset="100%" className="imm-stop-3" />
      </linearGradient>
    </defs>
    <circle
      cx="12"
      cy="8"
      r="4"
      fill="url(#neonGradient)"
      className="imm-stroke-1"
      strokeWidth="1.5"
    />
    <path
      d="M4 20c0-4 3.5-7 8-7s8 3 8 7"
      fill="url(#neonGradient)"
      className="imm-stroke-3"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </svg>
);

export interface UserMenuProps {
  style?: React.CSSProperties;
}

export const UserMenu: React.FC<UserMenuProps> = ({ style }) => {
  const dispatch = useDispatch<Dispatch>(),
    userdata = useSelector(selectUserdata),
    [loginModalVisible, setLoginModalVisible] = useState(false),
    [registerModalVisible, setRegisterModalVisible] = useState(false),
    [accountModalVisible, setAccountModalVisible] = useState(
      () => !!sessionStorage.getItem("immutable_profile_section"),
    ),
    /** A reset link from the password email carries ?reset=<token>. */
    [resetToken, setResetToken] = useState<string | null>(() =>
      new URLSearchParams(window.location.search).get("reset"),
    ),
    closeReset = () => {
      setResetToken(null);
      window.history.replaceState({}, document.title, window.location.pathname);
    },
    /** An invitation link opened by someone who is signed in, or signs in after opening it. */
    [joinToken, setJoinToken] = useState<string | null>(null),
    /** A new OAuth account picks its email before it is created (see OAuthSignupModal). */
    [oauthSignup, setOAuthSignup] = useState<OAuthSignup | null>(null),
    /** Why a provider's sign-in was refused, from its popup or, without one, from the server. */
    [refused, setRefused] = useState<Locked | null>(null),
    isSignedIn = !!userdata,
    processOAuthSuccess = useCallback(
      (data: any) => {
        if (data.type === "oauth_success" && data.userData) {
          if (data.userData.data) {
            dispatch(setUserdata(data.userData.data));
          }
        }
      },
      [dispatch],
    ),
    handleSignOut = () => {
      pipe(
        () => logoutUser(dispatch),
        () => setLoginModalVisible(false),
      )();
    },
    menuItems: MenuProps["items"] = [
      ...(isSignedIn && userdata?.email
        ? [
            {
              key: "user-email",
              label: userdata.email,
              disabled: true,
              style: { cursor: "default" },
            },
            {
              type: "divider" as const,
            },
          ]
        : []),
      ...(isSignedIn
        ? []
        : [
            {
              key: "sign-in",
              label: "Sign In",
              onClick: () => setLoginModalVisible(true),
            },
            {
              key: "register",
              label: "Register",
              onClick: () => setRegisterModalVisible(true),
            },
          ]),
      ...(isSignedIn
        ? [
            {
              key: "account",
              label: "Profile",
              onClick: () => setAccountModalVisible(true),
            },
            {
              key: "sign-out",
              label: "Sign Out",
              onClick: handleSignOut,
            },
          ]
        : []),
    ],
    avatarState = isSignedIn ? "signed-in" : "signed-out";

  useEffect(() => {
    const authOrigin = new URL(AUTH_URL).origin,
      onMessage = (event: MessageEvent) => {
        if (event.origin !== authOrigin) return;
        if (event.data?.type === "oauth_signup") {
          setLoginModalVisible(false);
          setRegisterModalVisible(false);
          setOAuthSignup(event.data);
        }
        if (event.data?.type === "oauth_locked") {
          setRegisterModalVisible(false);
          setRefused(event.data.locked);
        }
      };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(
    function openSignInOnARefusal() {
      if (refused) setLoginModalVisible(true);
    },
    [refused],
  );

  useEffect(function askWhyAProvidersSignInWasRefused() {
    const token = lockTokenIn(window.location.hash);
    if (token === null) return;
    window.history.replaceState({}, document.title, window.location.pathname);
    readLock(token)
      .then(setRefused)
      .catch(() => message.error("That link is invalid or has expired. Sign in again to see why"));
  }, []);

  useEffect(function confirmAccountFromWelcomeEmailLink() {
    const token = new URLSearchParams(window.location.search).get("confirm");
    if (!token) return;
    window.history.replaceState({}, document.title, window.location.pathname);
    confirmAccount(token)
      .then(() => message.success("Your account is confirmed"))
      .catch(() => message.error("That confirmation link is invalid or has expired"));
  }, []);

  useEffect(function openRegistrationFromInvitationLink() {
    if (new URLSearchParams(window.location.search).has("invite")) setRegisterModalVisible(true);
  }, []);

  useEffect(
    function offerToJoinFromInvitationLink() {
      const token = inviteToken();
      if (!userdata?.id || !token) return;
      clearInvite();
      setJoinToken(token);
    },
    [userdata?.id],
  );

  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search),
      hashParams = new URLSearchParams(window.location.hash.substring(1)),
      oauthSuccessParam = urlParams.get("oauth_success") || hashParams.get("oauth_success");

    if (oauthSuccessParam) {
      try {
        const data = JSON.parse(decodeURIComponent(oauthSuccessParam));
        processOAuthSuccess(data);
        window.history.replaceState({}, document.title, window.location.pathname);
      } catch {}
    }
  }, [processOAuthSuccess]);

  useEffect(() => {
    requestCurrentUser(dispatch).catch(() => {});
  }, [dispatch]);

  useEffect(() => {
    if (userdata) {
      return;
    }

    const ignore = () => {},
      stopWhenSignedIn = (userData?: { data?: unknown }) => {
        if (userData?.data) clearInterval(pollForSignIn);
      },
      pollForSignIn = setInterval(
        () => requestCurrentUser(dispatch).then(stopWhenSignedIn).catch(ignore),
        5000,
      ),
      timeoutId = setTimeout(() => {
        clearInterval(pollForSignIn);
      }, 30000);

    return () => {
      clearInterval(pollForSignIn);
      clearTimeout(timeoutId);
    };
  }, [dispatch, userdata]);

  useEffect(() => {
    let broadcastChannel: BroadcastChannel | null = null;
    try {
      broadcastChannel = new BroadcastChannel("oauth_success");
      broadcastChannel.onmessage = (event) => {
        if (event.data?.type === "oauth_success" && event.data.userData) {
          processOAuthSuccess(event.data);
        }
      };
    } catch {}

    return () => {
      if (broadcastChannel) {
        broadcastChannel.close();
      }
    };
  }, [processOAuthSuccess]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (
        event.data?.source === "react-devtools-bridge" ||
        event.data?.source === "react-devtools-content-script"
      ) {
        return;
      }

      const authOrigin = new URL(AUTH_URL).origin,
        uiOrigin = window.location.origin,
        isValidOrigin = event.origin === authOrigin || event.origin === uiOrigin,
        messageData = event.data,
        isValidMessage =
          messageData &&
          typeof messageData === "object" &&
          messageData.type === "oauth_success" &&
          messageData.userData;

      if (!isValidOrigin && !isValidMessage) {
        return;
      }

      if (isValidMessage) {
        processOAuthSuccess(messageData);
      }
    };

    window.addEventListener("message", handleMessage);
    return () => {
      window.removeEventListener("message", handleMessage);
    };
  }, [processOAuthSuccess]);

  return (
    <>
      <div className="user-menu" style={style}>
        <ConfigProvider theme={authTheme}>
          <Dropdown
            menu={{ items: menuItems }}
            trigger={["click"]}
            placement="bottomRight"
            rootClassName="user-menu-dropdown"
            getPopupContainer={(trigger) =>
              trigger.parentElement || document.body
            }
          >
            <button
              type="button"
              className="user-menu-trigger"
              aria-label={isSignedIn ? "Profile menu" : "Sign in or register"}
            >
              <Avatar
                icon={<NeonUserIcon />}
                className={\`user-menu-avatar \${avatarState}\`}
                size="large"
              />
            </button>
          </Dropdown>
        </ConfigProvider>
      </div>
      <Suspense fallback={null}>
        <LoginModal
          visible={loginModalVisible}
          refused={refused}
          onCancel={() => {
            setLoginModalVisible(false);
            setRefused(null);
          }}
        />
        <AccountModal
          visible={accountModalVisible}
          onCancel={() => setAccountModalVisible(false)}
        />
        <JoinAccountModal token={joinToken} onDone={() => setJoinToken(null)} />
        <OAuthSignupModal
          signup={oauthSignup}
          onCancel={() => setOAuthSignup(null)}
        />
        <ResetPasswordModal
          token={resetToken}
          onCancel={closeReset}
          onDone={() => {
            closeReset();
            setLoginModalVisible(true);
          }}
        />
        <RegisterModal
          visible={registerModalVisible}
          onCancel={() => setRegisterModalVisible(false)}
        />
      </Suspense>
    </>
  );
};

`;

  return generateFile({ dir, filename, content }, "add_auth_user_menu");
};

const add_auth_login_modal = async ({ LibDir }: ApiAppData) => {
  const dir = join(LibDir || "", "lib/typescript/components/auth"),
    filename = "LoginModal.tsx",
    content = `/**
 * Sign-in modal: passkey, password and OAuth sign-in, with views for a second factor, a
 * forgotten password, account recovery, and a locked login: why, and an appeal.
 *
 * @module components/auth/LoginModal
 * @example
 * \`\`\`tsx
 * import { LoginModal } from "@components/auth/LoginModal";
 * <LoginModal visible={open} onCancel={() => setOpen(false)} />;
 * \`\`\`
 */
import React, { useState, useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import type { Dispatch } from "redux";
import { Form, Input, Button, message } from "antd";
import { UserOutlined, LockOutlined } from "@ant-design/icons";
import "antd/dist/reset.css";
import { initiateOAuth } from "../../requests/User";
import { requestCurrentUser } from "../../requests/User";
import { signInWithPasskey } from "../../requests/Passkeys";
import {
  passwordSignIn,
  type TwoFactorChallenge,
} from "../../requests/Account";
import { selectUserdata } from "../../state/User";
import type { User } from "../../state/User";
import { OAuthButtons } from "./OAuthButtons";
import { AuthModal } from "./AuthModal";
import { TwoFactorForm } from "./login/TwoFactorForm";
import { ForgotPasswordForm } from "./login/ForgotPasswordForm";
import { RecoverAccountForm } from "./login/RecoverAccountForm";
import { LockedNotice, lockedIn } from "./login/LockedNotice";
import type { Locked } from "../../requests/AdminLog";

type View = "sign-in" | "two-factor" | "forgot-password" | "recover" | "locked";

const titles: Record<View, string> = {
  "sign-in": "Sign In",
  "two-factor": "Two-factor verification",
  "forgot-password": "Reset password",
  recover: "Recover account",
  locked: "Your login is locked",
};

export interface LoginModalProps {
  visible: boolean;
  onCancel: () => void;
  /** Opens on why a provider's sign-in was refused */
  refused?: Locked | null;
}

export const LoginModal: React.FC<LoginModalProps> = ({
  visible,
  onCancel,
  refused = null,
}) => {
  const dispatch = useDispatch<Dispatch>(),
    userdata = useSelector(selectUserdata),
    [form] = Form.useForm(),
    [loading, setLoading] = useState(false),
    [view, setView] = useState<View>("sign-in"),
    [pending, setPending] = useState<TwoFactorChallenge | null>(null),
    [userdataWhenModalOpened, setUserdataWhenModalOpened] = useState<User | null>(null),
    [oauthInProgress, setOauthInProgress] = useState(false),
    [locked, setLocked] = useState<Locked | null>(null),
    showLocked = (lock: Locked) => {
      setLocked(lock);
      setView("locked");
    },
    /** A lock opens its own view; any other failure is a message. */
    failed = (error: Error & { data?: any }, text: string) => {
      const lock = lockedIn(error);
      if (lock) return showLocked(lock);
      message.error(text);
    },
    finish = () =>
      requestCurrentUser(dispatch)
        .catch(() => null)
        .then(() => {
          form.resetFields();
          onCancel();
        }),
    askForSecondFactor = (challenge: TwoFactorChallenge) => {
      setPending(challenge);
      setView("two-factor");
    },
    /** Accounts that require two factors answer with a challenge instead of a token. */
    handleEmailLogin = (values: { email: string; password: string }) => {
      setLoading(true);
      passwordSignIn(values, dispatch)
        .then(({ two_factor }) => (two_factor ? askForSecondFactor(two_factor) : finish()))
        .catch((error) =>
          failed(
            error,
            error.message === "Invalid email or password" ? error.message : "Sign in failed",
          ),
        )
        .finally(() => setLoading(false));
    },
    handlePasskeyLogin = () =>
      signInWithPasskey(dispatch)
        .then((res) => (res?.two_factor ? askForSecondFactor(res.two_factor) : onCancel()))
        .catch((error) => failed(error, error.message)),
    handleOAuthLogin = (provider: string) => {
      setOauthInProgress(true);
      initiateOAuth(provider, window.location.origin + window.location.pathname);
    },
    back = () => setView("sign-in"),
    body = () => {
      switch (view) {
        case "two-factor":
          return (
            pending && (
              <TwoFactorForm
                pending={pending}
                onSignedIn={finish}
                onLocked={showLocked}
                onBack={back}
              />
            )
          );
        case "locked":
          return locked && <LockedNotice locked={locked} onBack={back} />;
        case "forgot-password":
          return <ForgotPasswordForm onBack={back} />;
        case "recover":
          return (
            <RecoverAccountForm
              onSignedIn={onCancel}
              onLocked={showLocked}
              onForgotPassword={() => setView("forgot-password")}
              onBack={back}
            />
          );
        default:
          return (
            <>
              <Form
                form={form}
                name="login"
                onFinish={handleEmailLogin}
                layout="vertical"
                autoComplete="off"
              >
                <Form.Item
                  name="email"
                  rules={[
                    { required: true, message: "Please input your email!" },
                    { type: "email", message: "Please enter a valid email!" },
                  ]}
                >
                  <Input prefix={<UserOutlined />} placeholder="Email" size="large" />
                </Form.Item>

                <Form.Item
                  name="password"
                  rules={[{ required: true, message: "Please input your password!" }]}
                >
                  <Input.Password prefix={<LockOutlined />} placeholder="Password" size="large" />
                </Form.Item>

                <Form.Item>
                  <Button type="primary" htmlType="submit" block size="large" loading={loading}>
                    Sign In
                  </Button>
                </Form.Item>

                <Form.Item>
                  <Button block size="large" onClick={handlePasskeyLogin}>
                    Sign in with a passkey
                  </Button>
                </Form.Item>

                <div className="auth-links">
                  <a onClick={() => setView("forgot-password")}>Forgot password?</a>
                  <a onClick={() => setView("recover")}>Recover account</a>
                </div>
              </Form>

              <OAuthButtons onSelect={handleOAuthLogin} />
            </>
          );
      }
    };

  useEffect(function rememberUserOnOpenAndResetToSignInOnClose() {
    if (visible) {
      setUserdataWhenModalOpened(userdata);
    } else {
      setUserdataWhenModalOpened(null);
      setOauthInProgress(false);
      setView("sign-in");
      setPending(null);
        setLocked(null);
    }
  }, [visible, userdata]);

  useEffect(
    function openOnARefusedProviderSignIn() {
      if (visible && refused) showLocked(refused);
    },
    [visible, refused],
  );

  useEffect(function closeWhenNewUserSignsIn() {
    if (!visible || !userdata) return;

    const currentUserId = userdata.id,
      previousUserId = userdataWhenModalOpened?.id || null;

    if (currentUserId && currentUserId !== previousUserId) {
      setOauthInProgress(false);
      onCancel();
    } else if (oauthInProgress && userdata) {
      setOauthInProgress(false);
      onCancel();
    }
  }, [visible, userdata, userdataWhenModalOpened, oauthInProgress, onCancel]);

  return (
    <AuthModal title={titles[view]} visible={visible} onCancel={onCancel}>
      {body()}
    </AuthModal>
  );
};
`;

  return generateFile({ dir, filename, content }, "add_auth_login_modal");
};

const add_auth_register_modal = async ({ LibDir }: ApiAppData) => {
  const dir = join(LibDir || "", "lib/typescript/components/auth"),
    filename = "RegisterModal.tsx",
    content = `/**
 * Registration modal: creates an account with a passkey or a password, or through OAuth.
 *
 * @module components/auth/RegisterModal
 * @example
 * \`\`\`tsx
 * import { RegisterModal } from "@components/auth/RegisterModal";
 * <RegisterModal visible={open} onCancel={() => setOpen(false)} />;
 * \`\`\`
 */
import React, { useState, useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import type { Dispatch } from "redux";
import { Form, Input, Button, message } from "antd";
import { UserOutlined, LockOutlined } from "@ant-design/icons";
import "antd/dist/reset.css";
import { registerUser, initiateOAuth } from "../../requests/User";
import { requestCurrentUser } from "../../requests/User";
import { registerPasskey, authorizeSetup } from "../../requests/Passkeys";
import { showRecoveryCodes } from "./RecoveryCodes";
import { selectUserdata } from "../../state/User";
import { OAuthButtons } from "./OAuthButtons";
import { AuthModal } from "./AuthModal";
import { sentenceOf } from "./account/accountErrors";
import { withInvite } from "./invite";
import { TwoFactorForm } from "./login/TwoFactorForm";
import type { TwoFactorChallenge } from "../../requests/Account";

export interface RegisterModalProps {
  visible: boolean;
  onCancel: () => void;
}

/** Field errors go on the form; anything else becomes one message */
const fieldsOf = (errors: Record<string, string | string[]>) =>
  Object.keys(errors).map((field) => ({
    name: field,
    errors: Array.isArray(errors[field]) ? errors[field] : [errors[field]],
  }));

const statusMessage = (error: any) => {
  switch (error?.status) {
    case 422:
      return "Validation failed. Please check your input.";
    case 500:
      return "Server error. Please try again later.";
    default:
      return error?.message || "Registration failed. Please try again.";
  }
};

const showRegisterError = (error: any, form: ReturnType<typeof Form.useForm>[0]) => {
  const data = error?.data,
    fields = data?.errors ? fieldsOf(data.errors) : [];
  switch (true) {
    case !!data && typeof data === "string":
      return void message.error(data);
    case fields.length > 0:
      form.setFields(fields);
      return void (fields[0].errors[0] && message.error(fields[0].errors[0]));
    case !!data?.errors:
      return void message.error("Registration failed. Please check your input.");
    case !!(data?.error || data?.message):
      return void message.error(sentenceOf(data.error || data.message));
    default:
      return void message.error(statusMessage(error));
  }
};

export const RegisterModal: React.FC<RegisterModalProps> = ({
  visible,
  onCancel,
}) => {
  const dispatch = useDispatch<Dispatch>(),
    [form] = Form.useForm(),
    [loading, setLoading] = useState(false),
    /** require_2fa: the new account's email is verified before it is signed in */
    [pending, setPending] = useState<TwoFactorChallenge | null>(null),
    userdata = useSelector(selectUserdata),
    /** Passkey sign-up needs only the email field, no password. */
    passkeySignup = (email: string) =>
      withInvite((token) => registerPasskey(email, dispatch, token)),
    /** The first account on a fresh instance needs the operator's setup code. */
    withSetupCode = (email: string) => (error: Error) => {
      const code =
        error.message === "setup_authorization_required" && window.prompt("Operator setup code");
      return code ? authorizeSetup(code).then(() => passkeySignup(email)) : Promise.reject(error);
    },
    handlePasskeyRegister = () =>
      form
        .validateFields(["email"])
        .then(({ email }) => passkeySignup(email).catch(withSetupCode(email)))
        .then((res) => {
          if (res.two_factor) return setPending(res.two_factor);
          showRecoveryCodes(res.recovery_codes);
          form.resetFields();
          message.success("Registration successful!");
          onCancel();
        })
        .catch((error) => error?.message && message.error(error.message)),
    handleEmailRegister = async (values: {
      email: string;
      password: string;
      password_confirmation?: string;
    }) => {
      setLoading(true);
      try {
        const res = await withInvite((token) =>
            registerUser({ email: values.email, password: values.password }, dispatch, token),
          ),
          challenge = (res as { two_factor?: TwoFactorChallenge }).two_factor;
        setLoading(false);
        if (challenge) return setPending(challenge);
        await requestCurrentUser(dispatch);
        form.resetFields();
        showRecoveryCodes((res as { recovery_codes?: string[] }).recovery_codes);
        message.success("Registration successful!");
        onCancel();
      } catch (error: any) {
        setLoading(false);
        console.error("Registration failed:", error);
        showRegisterError(error, form);
      }
    },
    handleOAuthLogin = (provider: string) =>
      initiateOAuth(provider, window.location.origin + window.location.pathname);

  useEffect(function closeOnceSignedIn() {
    if (visible && userdata?.id) onCancel();
  }, [visible, userdata?.id, onCancel]);

  return (
    <AuthModal
      title={pending ? "Verify your email" : "Register"}
      visible={visible}
      onCancel={onCancel}
    >
      {pending ? (
        <TwoFactorForm
          pending={pending}
          onSignedIn={() => {
            setPending(null);
            form.resetFields();
            message.success("Email verified. Welcome!");
            onCancel();
          }}
          onBack={() => setPending(null)}
        />
      ) : (
      <Form
        form={form}
        name="register"
        onFinish={handleEmailRegister}
        layout="vertical"
        autoComplete="off"
      >
        <Form.Item
          name="email"
          rules={[
            { required: true, message: "Please input your email!" },
            { type: "email", message: "Please enter a valid email!" },
          ]}
        >
          <Input prefix={<UserOutlined />} placeholder="Email" size="large" />
        </Form.Item>

        <Form.Item
          name="password"
          rules={[
            { required: true, message: "Please input your password!" },
            { min: 6, message: "Password must be at least 6 characters!" },
          ]}
        >
          <Input.Password
            prefix={<LockOutlined />}
            placeholder="Password"
            size="large"
          />
        </Form.Item>

        <Form.Item
          name="password_confirmation"
          dependencies={["password"]}
          rules={[
            { required: true, message: "Please confirm your password!" },
            ({ getFieldValue }) => ({
              validator(_, value) {
                if (!value || getFieldValue("password") === value) {
                  return Promise.resolve();
                }
                return Promise.reject(new Error("Passwords do not match!"));
              },
            }),
          ]}
        >
          <Input.Password
            prefix={<LockOutlined />}
            placeholder="Confirm Password"
            size="large"
          />
        </Form.Item>

        <Form.Item>
          <Button
            type="primary"
            htmlType="submit"
            block
            size="large"
            loading={loading}
          >
            Register
          </Button>
        </Form.Item>

        <Form.Item>
          <Button block size="large" onClick={handlePasskeyRegister}>
            Register with a passkey
          </Button>
        </Form.Item>
      </Form>
      )}

      {!pending && <OAuthButtons onSelect={handleOAuthLogin} showPrivacy />}
    </AuthModal>
  );
};
`;

  return generateFile({ dir, filename, content }, "add_auth_register_modal");
};

const add_auth_index = async ({ LibDir }: ApiAppData) => {
  const dir = join(LibDir || "", "lib/typescript/components/auth"),
    filename = "index.tsx",
    content = `export { UserMenu } from "../UserMenu";
export { AccountModal } from "./account/AccountModal";
export { showRecoveryCodes } from "./RecoveryCodes";
export { LoginModal } from "./LoginModal";
export { RegisterModal } from "./RegisterModal";
export { ResetPasswordModal } from "./ResetPasswordModal";
export { OAuthButtons } from "./OAuthButtons";
`;

  return generateFile({ dir, filename, content }, "add_auth_index");
};

export { add_auth_user_menu, add_auth_login_modal, add_auth_register_modal, add_auth_index };
