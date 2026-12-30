/**
 * Writes the UI of account invitations: the Team panel's list, and joining from a link.
 *
 * @module generators/add_auth/add_auth_account_invitations_ui
 * @example
 * ```ts
 * import { add_auth_account_invitations_ui } from "@/generators/add_auth/add_auth_account_invitations_ui";
 * await add_auth_account_invitations_ui(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFile } from "..";
import { ApiAppData } from "../add_api";

const invite = () => `/**
 * The invitation token of a ?invite= link, and registering with it.
 *
 * @module components/auth/invite
 * @example
 * \`\`\`ts
 * import { inviteToken, withInvite } from "@components/auth/invite";
 * await withInvite((token) => registerPasskey(email, dispatch, token));
 * \`\`\`
 */
export const inviteToken = () => new URLSearchParams(window.location.search).get("invite");

export const clearInvite = () =>
  window.history.replaceState({}, document.title, window.location.pathname);

/**
 * Registering uses the invitation up, so its token leaves the address before the user is signed
 * in, and comes back when the request fails
 */
export const withInvite = <T>(register: (token: string | null) => Promise<T>) => {
  const token = inviteToken(),
    { href } = window.location;
  if (token) clearInvite();
  return register(token).catch((error) => {
    window.history.replaceState({}, document.title, href);
    throw error;
  });
};
`;

const join_account_modal = () => `/**
 * Asks a signed-in user who opened an invitation link whether to join the account it is for.
 *
 * @module components/auth/JoinAccountModal
 * @example
 * \`\`\`tsx
 * import { JoinAccountModal } from "@components/auth/JoinAccountModal";
 * <JoinAccountModal token={token} onDone={() => setToken(null)} />;
 * \`\`\`
 */
import React from "react";
import { Button, message } from "antd";
import { useDispatch } from "react-redux";
import type { Dispatch } from "redux";
import { joinAccount } from "../../requests/Account";
import { requestCurrentUser } from "../../requests/User";
import { attemptAccount } from "./account/accountErrors";
import { AuthModal } from "./AuthModal";

interface JoinAccountModalProps {
  token: string | null;
  onDone: () => void;
}

export const JoinAccountModal: React.FC<JoinAccountModalProps> = ({ token, onDone }) => {
  const dispatch = useDispatch<Dispatch>(),
    join = () =>
      attemptAccount(joinAccount(token as string))
        .then(({ name }) => void message.success(\`You are in \${name} now\`))
        .then(() => requestCurrentUser(dispatch))
        .catch(() => null)
        .then(onDone);

  return (
    <AuthModal title="Join the account?" visible={!!token} onCancel={onDone}>
      <p>You opened an invitation. Joining lets its members work with you there.</p>
      <Button type="primary" block onClick={join}>
        Join
      </Button>
    </AuthModal>
  );
};
`;

const account_invitations_panel = () => `/**
 * Invites people into an account by email or link, with the reason they see once they join, and lists the invitations nobody has accepted.
 *
 * @module components/auth/account/AccountInvitations
 * @example
 * \`\`\`tsx
 * import { AccountInvitations } from "@components/auth/account/AccountInvitations";
 * <AccountInvitations accountId={account.id} />;
 * \`\`\`
 */
import React, { useCallback, useEffect, useState } from "react";
import { Button, Form, Input, List, Typography } from "antd";
import {
  inviteToAccount,
  listAccountInvitations,
  withdrawAccountInvitation,
} from "../../../requests/Account";
import { inviteLink, type Invitation } from "../../../requests/Passkeys";
import { attemptAccount } from "./accountErrors";
import { useReason } from "./useReason";

export const AccountInvitations: React.FC<{ accountId: string }> = ({ accountId }) => {
  const [form] = Form.useForm(),
    [pending, setPending] = useState<Invitation[]>([]),
    [link, setLink] = useState(""),
    { ask, dialog } = useReason(),
    load = useCallback(
      () => attemptAccount(listAccountInvitations(accountId)).then(setPending),
      [accountId],
    ),
    ignoreShownError = () => null,
    invite = ({ email }: { email?: string }) =>
      ask({ title: \`Invite \${email || "anyone with the link"}?\` }, (reason) =>
        attemptAccount(inviteToAccount(accountId, { email, reason }))
          .then(({ token }) => setLink(inviteLink(token as string)))
          .then(() => form.resetFields())
          .then(load)
          .catch(ignoreShownError),
      ),
    withdraw = (id: string) =>
      attemptAccount(withdrawAccountInvitation(accountId, id)).then(load).catch(ignoreShownError);

  useEffect(() => {
    setLink("");
    load().catch(ignoreShownError);
  }, [load]);

  return (
    <div data-testid="account-invitations">
      <Form form={form} layout="inline" onFinish={invite}>
        <Form.Item name="email" rules={[{ type: "email" }]}>
          <Input placeholder="Email, or empty for a link" aria-label="Invite email" />
        </Form.Item>
        <Button htmlType="submit">Invite</Button>
      </Form>
      {link && (
        <Typography.Paragraph copyable data-testid="account-invite-link">
          {link}
        </Typography.Paragraph>
      )}
      {pending.length > 0 && (
        <List
          size="small"
          header="Invited"
          dataSource={pending}
          rowKey="id"
          renderItem={({ id, email }) => (
            <List.Item
              actions={[
                <Button key="withdraw" size="small" onClick={() => withdraw(id)}>
                  Withdraw
                </Button>,
              ]}
            >
              {email || "Anyone with the link"}
            </List.Item>
          )}
        />
      )}
      {dialog}
    </div>
  );
};
`;

const account_invitations_panel_test = () => `import React from "react";
import { useDispatch } from "react-redux";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fakeAuthServer, giveReason, renderWithStore, stubBrowser } from "@test/fakeAuthServer";
import { setUserdata } from "../../../state/User";
import { UserMenu } from "../../UserMenu";
import { RegisterModal } from "../RegisterModal";
import { AccountInvitations } from "./AccountInvitations";

/** A window that loads on demand takes longer than the default second on a busy computer */
const click = async (name: string) =>
    userEvent.click(await screen.findByRole("button", { name }, { timeout: 10_000 })),
  SignOut = ({ children }: React.PropsWithChildren) => {
    const dispatch = useDispatch();
    React.useEffect(() => {
      dispatch(setUserdata(null as any));
    }, [dispatch]);
    return children;
  },
  register = async () => {
    renderWithStore(
      <SignOut>
        <RegisterModal visible onCancel={() => null} />
      </SignOut>,
    );
    await userEvent.type(await screen.findByPlaceholderText("Email"), "ada@example.com");
    await userEvent.type(screen.getByPlaceholderText("Password"), "a long password");
    await userEvent.type(screen.getByPlaceholderText("Confirm Password"), "a long password");
    await click("Register");
  };

beforeEach(() => {
  window.history.replaceState({}, "", "/");
  stubBrowser();
});

test("an admin invites by email, sees the link and withdraws it", async () => {
  const invited = { id: "i1", email: "ada@example.com", token: "secret" },
    pending: { current: object[] } = { current: [] },
    server = fakeAuthServer({
      "GET /accounts/Acme/invitations": () => ({ data: pending.current }),
      "POST /accounts/Acme/invitations": () => {
        pending.current = [invited];
        return [201, { data: invited }];
      },
      "DELETE /accounts/Acme/invitations/i1": () => {
        pending.current = [];
        return {};
      },
    });
  renderWithStore(<AccountInvitations accountId="Acme" />);
  await userEvent.type(screen.getByLabelText("Invite email"), "ada@example.com");
  await click("Invite");
  await giveReason("New hire");
  expect(await screen.findByTestId("account-invite-link")).toHaveTextContent("/?invite=secret");
  expect(server.called("POST /accounts/Acme/invitations")[0].body).toEqual({
    email: "ada@example.com",
    reason: "New hire",
  });

  await click("Withdraw");
  await waitFor(() => expect(screen.queryByText("ada@example.com")).toBeNull());
});

test("a full account says so", async () => {
  fakeAuthServer({
    "GET /accounts/Acme/invitations": () => ({ data: [] }),
    "POST /accounts/Acme/invitations": () => [409, { error: "member_limit" }],
  });
  renderWithStore(<AccountInvitations accountId="Acme" />);
  await click("Invite");
  await giveReason();
  expect(await screen.findByText(/no room for more members/)).toBeInTheDocument();
});

test("registering with a password sends the link's invitation, and a refusal keeps it", async () => {
  window.history.replaceState({}, "", "/?invite=secret");
  const server = fakeAuthServer({
    "POST /users/register": () => [422, { error: "identifier_mismatch" }],
  });
  await register();
  expect(await screen.findByText("That invitation is for another email")).toBeInTheDocument();
  expect(server.called("POST /users/register")[0].body.invitation).toBe("secret");
  expect(window.location.search).toBe("?invite=secret");
});

test("someone signed in is asked before the link joins them", async () => {
  window.history.replaceState({}, "", "/?invite=secret");
  const me = { id: "u1", email: "me@example.com", accounts: [] },
    server = fakeAuthServer({
      "GET /users/settings": () => ({ data: me }),
      "POST /accounts/join": () => ({ data: { id: "Acme", name: "Acme" } }),
    });
  await act(async () => {
    renderWithStore(<UserMenu />);
  });
  await click("Join");
  expect(await screen.findByText("You are in Acme now")).toBeInTheDocument();
  expect(server.called("POST /accounts/join")[0].body).toEqual({ token: "secret" });
  expect(window.location.search).toBe("");
});
`;

const add_auth_account_invitations_ui = async ({ AuthAccountUiDir }: ApiAppData) => {
  const authUiDir = join(AuthAccountUiDir, ".."),
    files: [string, string, string][] = [
      [authUiDir, "invite.ts", invite()],
      [authUiDir, "JoinAccountModal.tsx", join_account_modal()],
      [AuthAccountUiDir, "AccountInvitations.tsx", account_invitations_panel()],
      [AuthAccountUiDir, "AccountInvitations.test.tsx", account_invitations_panel_test()],
    ];
  return Promise.all(
    files.map(([dir, filename, content]) =>
      generateFile({ dir, filename, content }, "add_auth_account_invitations_ui"),
    ),
  ).then((all) => all.flat());
};

export { add_auth_account_invitations_ui };
