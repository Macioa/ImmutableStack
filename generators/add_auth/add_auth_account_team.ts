/**
 * Writes the account UI: the account switcher, the new account modal and the Team panel.
 *
 * @module generators/add_auth/add_auth_account_team
 * @example
 * ```ts
 * import { add_auth_team_panel } from "@/generators/add_auth/add_auth_account_team";
 * await add_auth_team_panel(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFile } from "..";
import { ApiAppData } from "../add_api";

/** Members of the current account and the changes a role allows */
const add_auth_team_panel = async ({ AuthAccountUiDir }: ApiAppData) => {
  const dir = AuthAccountUiDir,
    content = `/**
 * Profile panel: every account the user belongs to as a tree on the left, sub-accounts under their
 * parents, and the members of the account picked there on the right, each saying
 * which account shares them. Buttons to add, invite or remove members, rename, move, transfer or delete
 * only show on an account the user is an admin of. Each asks for a reason, which the people it
 * affects are emailed.
 *
 * @module components/auth/account/TeamPanel
 * @example
 * \`\`\`tsx
 * import { TeamPanel } from "@components/auth/account/TeamPanel";
 * <TeamPanel {...panelProps} />;
 * \`\`\`
 */
import React, { useCallback, useEffect, useState } from "react";
import { Button, Form, Input, List, Select, Tag } from "antd";
import { useDispatch, useSelector } from "react-redux";
import type { Dispatch } from "redux";
import {
  addAccountMember,
  deleteAccount,
  listAccountMembers,
  moveAccount,
  removeAccountMember,
  renameAccount,
  transferAccountOwnership,
  type AccountMember,
} from "../../../requests/Account";
import { requestCurrentUser, switchAccount } from "../../../requests/User";
import {
  descendantIds,
  selectAccounts,
  selectCurrentAccount,
  selectUserdata,
} from "../../../state/User";
import { reloadPage } from "../../../utils/reload";
import { attemptAccount } from "./accountErrors";
import { AccountInvitations } from "./AccountInvitations";
import { NewAccountModal } from "./NewAccountModal";
import { PanelHeader, type PanelProps } from "./panel";
import { useReason } from "./useReason";

type Action = "rename" | "move" | "transfer" | null;

const TOP_LEVEL = "top-level";

/** Members of the current account, and the changes the user may make. Access makes admins. */
/** How the panel names the signed-in user's role in the account */
const roleLabel = (isOwner: boolean, isAdmin: boolean) => {
  switch (true) {
    case isOwner:
      return "the owner";
    case isAdmin:
      return "an admin";
    default:
      return "a member";
  }
};

export const TeamPanel: React.FC<PanelProps> = () => {
  const dispatch = useDispatch<Dispatch>(),
    me = useSelector(selectUserdata)?.id,
    accounts = useSelector(selectAccounts),
    current = useSelector(selectCurrentAccount),
    [picked, setPicked] = useState<string | null>(null),
    account = accounts.find((a) => a.id === (picked ?? current?.id)),
    id = account?.id as string,
    [members, setMembers] = useState<AccountMember[]>([]),
    [action, setAction] = useState<Action>(null),
    [creating, setCreating] = useState(false),
    [form] = Form.useForm(),
    { ask, dialog } = useReason(),
    isOwner = account?.role === "owner",
    isAdmin = !!account?.admin,
    beneath = descendantIds(accounts, id),
    parents = accounts.filter((a) => a.admin && a.id !== id && !beneath.includes(a.id as string)),
    candidates = members.filter((m) => !m.inherited && m.role !== "owner"),
    affectsOthers = members.some((m) => m.user_id !== me) || beneath.length > 0,
    accountName = (from: string | null) =>
      accounts.find((a) => a.id === from)?.name || "a parent account",
    currentId = current?.id as string,
    branch = accounts,
    depthIn = (accountId: string) =>
      branch.filter((a) => descendantIds(accounts, a.id as string).includes(accountId)).length,
    load = useCallback(
      () => (id ? attemptAccount(listAccountMembers(id)).then(setMembers) : Promise.resolve()),
      [id],
    ),
    ignoreShownError = () => null,
    runThenReload = (request: Promise<unknown>) =>
      attemptAccount(request)
        .then(() => setAction(null))
        .then(() => requestCurrentUser(dispatch))
        .then(load)
        .catch(ignoreShownError),
    add = ({ email }: { email: string }) =>
      ask({ title: \`Add \${email}?\` }, (reason) =>
        attemptAccount(addAccountMember(id, email, reason))
          .then(() => form.resetFields())
          .then(load)
          .catch(ignoreShownError),
      ),
    remove = (reason: string) =>
      id !== currentId
        ? runThenReload(deleteAccount(id, { reason })).then(() => setPicked(null))
        : attemptAccount(
            deleteAccount(id, {
              reason,
              beforePurge: () =>
                switchAccount(dispatch, accounts.find((a) => a.id !== id)?.id || null),
            }),
          )
            .then(reloadPage)
            .catch(ignoreShownError),
    memberActions = (member: AccountMember) => {
      if (member.inherited || !isAdmin || member.role === "owner") return [];
      return [
        <Button
          key="remove"
          size="small"
          danger
          onClick={() =>
            ask(
              {
                title: \`Remove \${member.email}?\`,
                needed: member.user_id !== me,
                danger: true,
              },
              (reason) => runThenReload(removeAccountMember(id, member.user_id, reason)),
            )
          }
        >
          Remove
        </Button>,
      ];
    },
    newAccount = (
      <>
        <Button onClick={() => setCreating(true)}>New account</Button>
        <NewAccountModal visible={creating} onCancel={() => setCreating(false)} />
      </>
    );

  useEffect(() => {
    load().catch(() => null);
  }, [load]);

  if (!account)
    return (
      <>
        <PanelHeader title="Team">You have no account yet.</PanelHeader>
        {newAccount}
      </>
    );

  return (
    <>
      <PanelHeader title="Team">Your teams. Pick one to see who works in it.</PanelHeader>
      <div className="team-split">
        <ul className="list-box team-tree" role="listbox" aria-label="Accounts">
          {branch.map((a) => (
            <li
              key={a.id}
              role="option"
              aria-selected={a.id === id}
              className={a.id === id ? "list-box-row selected" : "list-box-row"}
              style={{ paddingLeft: 10 + depthIn(a.id as string) * 16 }}
              onClick={() => {
                setAction(null);
                setPicked(a.id as string);
              }}
            >
              <span>{a.name}</span>
              {a.id === currentId && <span className="team-you">current</span>}
            </li>
          ))}
        </ul>
        <div>
          <div className="team-group-name">
            {account.name}
            <span className="team-group-note">you are {roleLabel(isOwner, isAdmin)}</span>
          </div>
          <List
            className="team-members"
            size="small"
            locale={{ emptyText: "No members" }}
            dataSource={members}
            rowKey="user_id"
            renderItem={(member) => (
              <List.Item actions={memberActions(member)}>
                <span className="team-member">
                  {member.email} {member.user_id === me && <span className="team-you">you</span>}
                  {member.role === "owner" && <Tag>owner</Tag>}
                  {member.admin && <Tag>admin</Tag>}
                  {member.inherited && (
                    <Tag className="team-from">
                      from {member.from_account_name || accountName(member.from_account_id)}
                    </Tag>
                  )}
                </span>
              </List.Item>
            )}
          />
          {isAdmin && (
            <>
              <Form form={form} layout="inline" onFinish={add}>
                <Form.Item name="email" rules={[{ required: true, type: "email" }]}>
                  <Input placeholder="Email" aria-label="Member email" />
                </Form.Item>
                <Button type="primary" htmlType="submit">
                  Add member
                </Button>
              </Form>
              <AccountInvitations accountId={id} />
              <div className="account-actions">
                {newAccount}
                <Button onClick={() => setAction("rename")}>Rename</Button>
                <Button onClick={() => setAction("move")}>Move</Button>
                {isOwner && (
                  <>
                    <Button onClick={() => setAction("transfer")}>Transfer ownership</Button>
                    <Button
                      danger
                      onClick={() =>
                        ask(
                          {
                            title: \`Delete \${account.name}?\`,
                            note: "Its data is deleted for every member.",
                            needed: affectsOthers,
                            danger: true,
                          },
                          remove,
                        )
                      }
                    >
                      Delete account
                    </Button>
                  </>
                )}
              </div>
            </>
          )}
          {!isAdmin && <div className="account-actions">{newAccount}</div>}
          {isAdmin && action === "rename" && (
            <Form
              className="account-actions"
              initialValues={{ name: account.name }}
              onFinish={({ name }) =>
                ask({ title: \`Rename to \${name}?\`, needed: affectsOthers }, (reason) =>
                  runThenReload(renameAccount(id, name, reason)),
                )
              }
            >
              <Form.Item name="name" rules={[{ required: true, whitespace: true, max: 120 }]}>
                <Input aria-label="Account name" />
              </Form.Item>
              <Button htmlType="submit">Save name</Button>
            </Form>
          )}
          {isAdmin && action === "move" && (
            <Form
              className="account-actions"
              onFinish={({ parent }) =>
                ask(
                  {
                    title: \`Move \${account.name}?\`,
                    needed: affectsOthers || parent !== TOP_LEVEL,
                  },
                  (reason) =>
                    runThenReload(moveAccount(id, parent === TOP_LEVEL ? null : parent, reason)),
                )
              }
            >
              <Form.Item name="parent" rules={[{ required: true }]}>
                <Select
                  aria-label="New parent"
                  placeholder="New parent"
                  style={{ minWidth: 200 }}
                  options={[
                    { value: TOP_LEVEL, label: "Top level" },
                    ...parents.map((a) => ({ value: a.id as string, label: a.name })),
                  ]}
                />
              </Form.Item>
              <Button htmlType="submit">Move account</Button>
            </Form>
          )}
          {isOwner && action === "transfer" && (
            <Form
              className="account-actions"
              onFinish={({ user_id }) =>
                ask({ title: \`Transfer \${account.name}?\` }, (reason) =>
                  runThenReload(transferAccountOwnership(id, user_id, reason)),
                )
              }
            >
              <Form.Item name="user_id" rules={[{ required: true }]}>
                <Select
                  aria-label="New owner"
                  placeholder="New owner"
                  style={{ minWidth: 200 }}
                  options={candidates.map((m) => ({
                    value: m.user_id,
                    label: m.email,
                  }))}
                />
              </Form.Item>
              <Button htmlType="submit">Transfer</Button>
            </Form>
          )}
        </div>
      </div>
      {dialog}
    </>
  );
};
`;

  return generateFile({ dir, filename: "TeamPanel.tsx", content }, "add_auth_team_panel");
};

/** Creates an account and switches to it */
const add_auth_new_account_modal = async ({ AuthAccountUiDir }: ApiAppData) => {
  const dir = AuthAccountUiDir,
    content = `/**
 * Modal that creates an account, at the top level or beneath one the user administers, and
 * switches to it.
 *
 * @module components/auth/account/NewAccountModal
 * @example
 * \`\`\`tsx
 * import { NewAccountModal } from "@components/auth/account/NewAccountModal";
 * <NewAccountModal visible={creating} onCancel={() => setCreating(false)} />;
 * \`\`\`
 */
import React from "react";
import { Button, Form, Input, Select } from "antd";
import { useDispatch, useSelector } from "react-redux";
import type { Dispatch } from "redux";
import { createAccount } from "../../../requests/Account";
import { switchAccount } from "../../../requests/User";
import { selectAccounts } from "../../../state/User";
import { reloadPage } from "../../../utils/reload";
import { AuthModal } from "../AuthModal";
import { attemptAccount } from "./accountErrors";

interface NewAccountModalProps {
  visible: boolean;
  onCancel: () => void;
}

export const NewAccountModal: React.FC<NewAccountModalProps> = ({ visible, onCancel }) => {
  const dispatch = useDispatch<Dispatch>(),
    accounts = useSelector(selectAccounts),
    parents = accounts.filter(({ admin }) => admin),
    create = (attrs: { name: string; parent_account_id?: string }) =>
      attemptAccount(createAccount(attrs))
        .then(({ id }) => switchAccount(dispatch, id))
        .then(reloadPage);

  return (
    <AuthModal title="New account" visible={visible} onCancel={onCancel}>
      <Form layout="vertical" onFinish={(attrs) => create(attrs).catch(() => null)}>
        <Form.Item
          name="name"
          label="Name"
          rules={[{ required: true, whitespace: true, max: 120 }]}
        >
          <Input />
        </Form.Item>
        <Form.Item name="parent_account_id" label="Parent (optional)">
          <Select
            allowClear
            placeholder="Top level"
            options={parents.map(({ id, name }) => ({
              value: id,
              label: name,
            }))}
          />
        </Form.Item>
        <Button type="primary" htmlType="submit" block>
          Create account
        </Button>
      </Form>
    </AuthModal>
  );
};
`;

  return generateFile(
    { dir, filename: "NewAccountModal.tsx", content },
    "add_auth_new_account_modal",
  );
};

/** The accounts API's error codes as sentences */
const add_auth_account_errors = async ({ AuthAccountUiDir }: ApiAppData) => {
  const dir = AuthAccountUiDir,
    content = `/**
 * The accounts API's error codes as sentences, and a helper that shows them.
 *
 * @module components/auth/account/accountErrors
 * @example
 * \`\`\`ts
 * import { attemptAccount } from "@components/auth/account/accountErrors";
 * await attemptAccount(renameAccount(id, name));
 * \`\`\`
 */
import { message } from "antd";

const sentences: Record<string, string> = {
  cycle: "An account cannot be moved inside itself",
  too_deep: "Accounts cannot be nested that deeply",
  has_children: "Move or delete the sub-accounts first",
  last_account: "You cannot delete your only account",
  already_member: "That person is already a member",
  owner: "The owner always keeps this",
  inherited: "That person is a member through a parent account",
  not_a_member: "That person is not a member of this account",
  nothing_chosen: "Choose at least one tag or group",
  unknown_tag: "One of those tags does not exist",
  unknown_group: "One of those groups does not exist",
  locked: "Every account keeps its admin access",
  member_limit: "This account's plan has no room for more members",
  invalid_invitation: "That invitation has expired or was used already",
  identifier_mismatch: "That invitation is for another email",
  not_an_account_invitation: "That invitation is for registering, and you have a user already",
  reason_required: "Give a reason: this affects someone else",
  reason_too_long: "That reason is too long",
  already_appealed: "Your appeal is waiting for an answer already",
  already_decided: "That appeal was decided already",
  own_appeal: "Someone else has to decide your own appeal",
  outdated: "That was undone already, so there is nothing to appeal",
  not_dismissable: "Only the notice of a removal can be dismissed",
  account_disabled: "That account is disabled",
  invalid_token: "Sign in again to appeal: this page is too old",
  "User not found": "There is no user with that email",
};

export const sentenceOf = (error: string) => sentences[error] || error;

/** Shows the server's error as a sentence and passes the failure on. */
export const attemptAccount = <T>(request: Promise<T>) =>
  request.catch((e: Error) => {
    message.error(sentenceOf(e.message));
    throw e;
  });
`;

  return generateFile({ dir, filename: "accountErrors.ts", content }, "add_auth_account_errors");
};

/** The switcher and the Team panel, as each role */
const add_auth_team_panel_test = async ({ AuthAccountUiDir }: ApiAppData) => {
  const dir = AuthAccountUiDir,
    content = `import React, { useEffect } from "react";
import { useDispatch } from "react-redux";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  fakeAuthServer,
  giveReason,
  renderWithStore,
  security,
  stubBrowser,
} from "@test/fakeAuthServer";
import { setUserdata } from "../../../state/User";
import { AccountModal } from "./AccountModal";

const account = (id: string, overrides = {}) => ({
    id,
    name: id,
    parent_account_id: null,
    depth: 0,
    role: "owner",
    admin: true,
    inherited: false,
    ...overrides,
  }),
  SignedIn = ({ accounts, children }: React.PropsWithChildren<{ accounts: object[] }>) => {
    const dispatch = useDispatch();
    useEffect(() => {
      dispatch(
        setUserdata({
          id: "u1",
          email: "me@example.com",
          accounts,
          current_account_id: (accounts[0] as { id?: string })?.id,
        } as any),
      );
    }, [dispatch, accounts]);
    return children;
  },
  renderAs = (accounts: object[], ui: React.ReactElement) =>
    renderWithStore(<SignedIn accounts={accounts}>{ui}</SignedIn>),
  member = (email: string, overrides = {}) => ({
    user_id: email,
    email,
    role: "member",
    inherited: false,
    from_account_id: null,
    ...overrides,
  }),
  openTeam = async (current: object) => {
    renderAs([current], <AccountModal visible onCancel={() => null} />);
    await userEvent.click(await screen.findByRole("menuitem", { name: /Team/ }));
  },
  button = (name: string) => screen.queryByRole("button", { name });

beforeEach(() => {
  localStorage.clear();
  stubBrowser();
});

test("the Accounts panel lists every account, switches and creates", async () => {
  const accounts = [account("Acme"), account("East", { parent_account_id: "Acme", depth: 1 })],
    server = fakeAuthServer({
      "GET /users/security": () => security(),
      "POST /users/token": () => ({ expires_in: 900 }),
      "GET /users/settings": () => ({
        data: { id: "u1", accounts, current_account_id: "Acme", account_scope: "subtree" },
      }),
    });
  renderAs(
    accounts,
    <AccountModal visible onCancel={() => null} />,
  );
  await userEvent.click(await screen.findByRole("menuitem", { name: "Accounts" }));
  expect(await screen.findByText("You are working in Acme.")).toBeInTheDocument();
  expect(screen.getByText("East")).toBeInTheDocument();
  expect(screen.getByText("current")).toBeInTheDocument();
  expect(screen.getByLabelText("Search accounts")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "+ New account" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("switch", { name: "Include sub-accounts" }));
  await waitFor(() =>
    expect(server.called("POST /users/token")[0].body).toEqual({ account_id: "Acme", scope: "subtree" }),
  );
  await userEvent.click(screen.getByRole("button", { name: "Work here" }));
  await waitFor(() =>
    expect(server.called("POST /users/token")[1].body).toEqual({ account_id: "East", scope: "self" }),
  );
  expect(Object.keys(localStorage)).toEqual([]);
});

test("a plain member sees the members and no changes", async () => {
  fakeAuthServer({
    "GET /users/security": () => security(),
    "GET /accounts/Acme/members": () => ({ data: [member("boss@example.com", { role: "owner" })] }),
  });
  await openTeam(account("Acme", { role: "member", admin: false }));

  expect(await screen.findByText(/boss@example.com/)).toBeInTheDocument();
  expect(button("New account")).toBeInTheDocument();
  ["Add member", "Rename", "Move", "Transfer ownership", "Delete account"].forEach((name) =>
    expect(button(name)).toBeNull(),
  );
});

test("an admin adds members but cannot transfer or delete", async () => {
  const server = fakeAuthServer({
    "GET /users/security": () => security(),
    "GET /accounts/Acme/members": () => ({
      data: [member("up@example.com", { inherited: true, from_account_id: "Top" })],
    }),
    "POST /accounts/Acme/members": () => [201, { data: member("new@example.com") }],
  });
  await openTeam(account("Acme", { role: "member", admin: true }));

  expect(await screen.findByText("from a parent account")).toBeInTheDocument();
  expect(button("Remove")).toBeNull();
  expect(button("Transfer ownership")).toBeNull();
  expect(button("Delete account")).toBeNull();

  await userEvent.type(screen.getByLabelText("Member email"), "new@example.com");
  await userEvent.click(screen.getByRole("button", { name: "Add member" }));
  expect(await screen.findByRole("button", { name: "Confirm" })).toBeDisabled();
  expect(server.called("POST /accounts/Acme/members")).toHaveLength(0);
  await giveReason("New hire");
  await waitFor(() =>
    expect(server.called("POST /accounts/Acme/members")[0]?.body).toEqual({
      email: "new@example.com",
      reason: "New hire",
    }),
  );
});

test("removing, renaming and deleting send the reason; alone, it is optional", async () => {
  const people = { current: [member("u1"), member("ada@example.com")] },
    server = fakeAuthServer({
      "GET /users/security": () => security(),
      "GET /users/settings": () => [401, {}],
      "GET /accounts/Acme/members": () => ({ data: people.current }),
      "DELETE /accounts/Acme/members/ada@example.com": () => {
        people.current = [member("u1")];
        return {};
      },
      "PUT /accounts/Acme": () => ({ data: account("Acme") }),
    });
  await openTeam(account("Acme"));
  await userEvent.click((await screen.findAllByRole("button", { name: "Remove" }))[1]);
  await giveReason("Left the team");
  await waitFor(() =>
    expect(server.called("DELETE /accounts/Acme/members/ada@example.com")[0]?.body).toEqual({
      reason: "Left the team",
    }),
  );
  server.calls.length = 0;
  await userEvent.click(screen.getByRole("menuitem", { name: "Accounts" }));
  await userEvent.click(screen.getByRole("menuitem", { name: /Team/ }));
  await waitFor(() => expect(screen.queryByText("ada@example.com")).toBeNull());
  await userEvent.click(await screen.findByRole("button", { name: "Rename" }));
  await userEvent.click(await screen.findByRole("button", { name: "Save name" }));
  expect(await screen.findByLabelText("Reason (optional)")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
  await waitFor(() => expect(server.called("PUT /accounts/Acme")).toHaveLength(1));
});

test("a refused change shows a sentence", async () => {
  fakeAuthServer({
    "GET /users/security": () => security(),
    "GET /accounts/Acme/members": () => ({ data: [] }),
    "POST /accounts/Acme/members": () => [404, { error: "User not found" }],
  });
  await openTeam(account("Acme"));

  await userEvent.type(await screen.findByLabelText("Member email"), "no@example.com");
  await userEvent.click(screen.getByRole("button", { name: "Add member" }));
  await giveReason();
  expect(await screen.findByText("There is no user with that email")).toBeInTheDocument();
});

test("an admin who is not the owner can create beneath the account, a member cannot", async () => {
  fakeAuthServer({
    "GET /users/security": () => security(),
    "GET /accounts/Acme/members": () => ({ data: [] }),
  });
  renderAs(
    [
      account("Acme", { role: "member", admin: true }),
      account("Other", { role: "member", admin: false }),
    ],
    <AccountModal visible onCancel={() => null} />,
  );
  await userEvent.click(await screen.findByRole("menuitem", { name: /Team/ }));
  await userEvent.click(await screen.findByRole("button", { name: "New account" }));
  fireEvent.mouseDown(await screen.findByRole("combobox", { name: "Parent (optional)" }));
  const options = { selector: ".ant-select-item-option-content" };
  expect(await screen.findByText("Acme", options)).toBeInTheDocument();
  expect(screen.queryByText("Other", options)).toBeNull();
});

test("an account is indented only beneath a parent that is listed", async () => {
  fakeAuthServer({ "GET /users/security": () => security() });
  renderAs(
    [
      account("Mine"),
      account("Shop", { parent_account_id: "unseen", depth: 2 }),
      account("Stall", { parent_account_id: "Shop", depth: 3 }),
    ],
    <AccountModal visible onCancel={() => null} />,
  );
  await userEvent.click(await screen.findByRole("menuitem", { name: "Accounts" }));
  const indent = (name: string) =>
    screen.getAllByText(name)[0].closest("td")?.style.getPropertyValue("--indent");
  await screen.findByText("Stall");
  expect(indent("Shop")).toBe("0px");
  expect(indent("Stall")).toBe("20px");
});
`;

  return generateFile({ dir, filename: "TeamPanel.test.tsx", content }, "add_auth_team_panel_test");
};

/** Reloads the page after the current account changes */
const add_auth_reload = async ({ LibDir }: ApiAppData) => {
  const dir = join(LibDir, "lib/typescript/utils"),
    content = `/**
 * Reloads the page after the current account changes: it clears the previous account's rows from
 * the store and reconnects the sockets.
 *
 * @module utils/reload
 * @example
 * \`\`\`ts
 * import { reloadPage } from "@utils/reload";
 * reloadPage();
 * \`\`\`
 */
export const reloadPage = () => window.location.reload();
`;

  return generateFile({ dir, filename: "reload.ts", content }, "add_auth_reload");
};

export {
  add_auth_team_panel,
  add_auth_new_account_modal,
  add_auth_account_errors,
  add_auth_team_panel_test,
  add_auth_reload,
};
