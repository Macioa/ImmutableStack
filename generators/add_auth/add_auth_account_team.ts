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
const add_auth_team_panel = async ({ LibDir }: ApiAppData) => {
  const dir = join(LibDir, "lib/typescript/components/auth/account"),
    content = `/**
 * Account modal panel: the current account's members, and the changes the user's role allows
 * (adding and removing members, renaming, moving, transferring and deleting the account).
 *
 * @module components/auth/account/TeamPanel
 * @example
 * \`\`\`tsx
 * import { TeamPanel } from "@components/auth/account/TeamPanel";
 * <TeamPanel {...panelProps} />;
 * \`\`\`
 */
import React, { useCallback, useEffect, useState } from "react";
import { Button, Form, Input, List, Popconfirm, Select, Tag } from "antd";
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
import { requestCurrentUser } from "../../../requests/User";
import {
  descendantIds,
  selectAccounts,
  selectCurrentAccount,
  setCurrentAccount,
} from "../../../state/User";
import { reloadPage } from "../../../utils/reload";
import { attemptAccount } from "./accountErrors";
import { NewAccountModal } from "./NewAccountModal";
import { PanelHeader, type PanelProps } from "./panel";

type Action = "rename" | "move" | "transfer" | null;

const TOP_LEVEL = "top-level";

/** Members of the current account, and the changes the user's role allows. */
export const TeamPanel: React.FC<PanelProps> = () => {
  const dispatch = useDispatch<Dispatch>(),
    accounts = useSelector(selectAccounts),
    account = useSelector(selectCurrentAccount),
    id = account?.id as string,
    [members, setMembers] = useState<AccountMember[]>([]),
    [action, setAction] = useState<Action>(null),
    [creating, setCreating] = useState(false),
    [form] = Form.useForm(),
    isOwner = account?.role === "owner",
    isAdmin = isOwner || account?.role === "admin",
    beneath = descendantIds(accounts, id),
    parents = accounts.filter(
      (a) => a.role !== "member" && a.id !== id && !beneath.includes(a.id as string),
    ),
    candidates = members.filter((m) => !m.inherited && m.role !== "owner"),
    accountName = (from: string | null) =>
      accounts.find((a) => a.id === from)?.name || "a parent account",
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
    add = (attrs: { email: string; role: "member" | "admin" }) =>
      attemptAccount(addAccountMember(id, attrs))
        .then(() => form.resetFields())
        .then(load)
        .catch(ignoreShownError),
    remove = () =>
      attemptAccount(deleteAccount(id))
        .then(() => {
          dispatch(setCurrentAccount(accounts.find((a) => a.id !== id)?.id || null));
          reloadPage();
        })
        .catch(ignoreShownError),
    memberActions = (member: AccountMember) => {
      if (member.inherited)
        return [<span key="from">from {accountName(member.from_account_id)}</span>];
      if (!isAdmin || member.role === "owner") return [];
      return [
        <Popconfirm
          key="remove"
          title={\`Remove \${member.email}?\`}
          onConfirm={() => runThenReload(removeAccountMember(id, member.user_id))}
        >
          <Button size="small" danger>
            Remove
          </Button>
        </Popconfirm>,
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
      <PanelHeader title="Team">Members of {account.name}.</PanelHeader>
      <List
        dataSource={members}
        rowKey="user_id"
        renderItem={(member) => (
          <List.Item actions={memberActions(member)}>
            {member.email} <Tag>{member.role}</Tag>
          </List.Item>
        )}
      />
      {isAdmin && (
        <>
          <Form form={form} layout="inline" initialValues={{ role: "member" }} onFinish={add}>
            <Form.Item name="email" rules={[{ required: true, type: "email" }]}>
              <Input placeholder="Email" aria-label="Member email" />
            </Form.Item>
            <Form.Item name="role">
              <Select aria-label="Role" options={["member", "admin"].map((value) => ({ value }))} />
            </Form.Item>
            <Button type="primary" htmlType="submit">
              Add member
            </Button>
          </Form>
          <div className="account-actions">
            {newAccount}
            <Button onClick={() => setAction("rename")}>Rename</Button>
            <Button onClick={() => setAction("move")}>Move</Button>
            {isOwner && (
              <>
                <Button onClick={() => setAction("transfer")}>Transfer ownership</Button>
                <Popconfirm
                  title={\`Delete \${account.name}?\`}
                  description="Its data is deleted for every member."
                  onConfirm={remove}
                >
                  <Button danger>Delete account</Button>
                </Popconfirm>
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
          onFinish={({ name }) => runThenReload(renameAccount(id, name))}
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
            runThenReload(moveAccount(id, parent === TOP_LEVEL ? null : parent))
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
          onFinish={({ user_id }) => runThenReload(transferAccountOwnership(id, user_id))}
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
    </>
  );
};
`;

  return generateFile({ dir, filename: "TeamPanel.tsx", content }, "add_auth_team_panel");
};

/** Switches the current account; hidden while there is one */
const add_auth_account_switcher = async ({ LibDir }: ApiAppData) => {
  const dir = join(LibDir, "lib/typescript/components/auth/account"),
    content = `/**
 * Menu beside the user menu that switches the account the app acts in, includes its sub-accounts
 * in what it reads, or creates another one.
 *
 * @module components/auth/account/AccountSwitcher
 * @example
 * \`\`\`tsx
 * import { AccountSwitcher } from "@components/auth/account/AccountSwitcher";
 * <AccountSwitcher />;
 * \`\`\`
 */
import React, { useState } from "react";
import { Dropdown, Switch, type MenuProps } from "antd";
import { CheckOutlined, DownOutlined, PlusOutlined } from "@ant-design/icons";
import { useDispatch, useSelector } from "react-redux";
import type { Dispatch } from "redux";
import {
  descendantIds,
  selectAccounts,
  selectCurrentAccount,
  selectIncludeSubAccounts,
  setCurrentAccount,
  setIncludeSubAccounts,
} from "../../../state/User";
import { reloadPage } from "../../../utils/reload";
import { NewAccountModal } from "./NewAccountModal";
import "./account.css";

/** Hidden until the user has more than one account; the Team panel creates the second. */
export const AccountSwitcher: React.FC = () => {
  const dispatch = useDispatch<Dispatch>(),
    accounts = useSelector(selectAccounts),
    current = useSelector(selectCurrentAccount),
    includeSubAccounts = useSelector(selectIncludeSubAccounts),
    [creating, setCreating] = useState(false),
    currentId = current?.id as string,
    choose = (id: string) => {
      dispatch(setCurrentAccount(id));
      reloadPage();
    },
    toggleSubAccounts = () => {
      dispatch(setIncludeSubAccounts(!includeSubAccounts));
      reloadPage();
    },
    items: MenuProps["items"] = [
      ...accounts.map(({ id, name, depth }) => ({
        key: id as string,
        label: <span style={{ paddingLeft: depth * 12 }}>{name}</span>,
        icon: id === currentId ? <CheckOutlined /> : undefined,
        onClick: () => choose(id as string),
      })),
      { type: "divider" as const },
      ...(descendantIds(accounts, currentId).length
        ? [
            {
              key: "include-sub-accounts",
              label: (
                <span className="account-switcher-toggle">
                  Include sub-accounts
                  <Switch size="small" checked={includeSubAccounts} />
                </span>
              ),
              onClick: toggleSubAccounts,
            },
          ]
        : []),
      {
        key: "new-account",
        icon: <PlusOutlined />,
        label: "New account",
        onClick: () => setCreating(true),
      },
    ];

  if (!current || accounts.length < 2) return null;

  return (
    <>
      <Dropdown
        menu={{ items, selectedKeys: [currentId] }}
        trigger={["click"]}
        placement="bottomRight"
        rootClassName="user-menu-dropdown"
      >
        <button type="button" className="account-switcher">
          {current.name} <DownOutlined />
        </button>
      </Dropdown>
      <NewAccountModal visible={creating} onCancel={() => setCreating(false)} />
    </>
  );
};
`;

  return generateFile(
    { dir, filename: "AccountSwitcher.tsx", content },
    "add_auth_account_switcher",
  );
};

/** Creates an account and switches to it */
const add_auth_new_account_modal = async ({ LibDir }: ApiAppData) => {
  const dir = join(LibDir, "lib/typescript/components/auth/account"),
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
import { selectAccounts, setCurrentAccount } from "../../../state/User";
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
    parents = accounts.filter(({ role }) => role !== "member"),
    create = (attrs: { name: string; parent_account_id?: string }) =>
      attemptAccount(createAccount(attrs)).then(({ id }) => {
        dispatch(setCurrentAccount(id));
        reloadPage();
      });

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
const add_auth_account_errors = async ({ LibDir }: ApiAppData) => {
  const dir = join(LibDir, "lib/typescript/components/auth/account"),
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
  owner: "The owner cannot be removed",
  inherited: "That person is a member through a parent account",
  not_a_member: "That person is not a member of this account",
  invalid_role: "That role cannot be given to a member",
  "User not found": "There is no user with that email",
};

/** Shows the server's error as a sentence and passes the failure on. */
export const attemptAccount = <T>(request: Promise<T>) =>
  request.catch((e: Error) => {
    message.error(sentences[e.message] || e.message);
    throw e;
  });
`;

  return generateFile({ dir, filename: "accountErrors.ts", content }, "add_auth_account_errors");
};

/** The switcher and the Team panel, as each role */
const add_auth_team_panel_test = async ({ LibDir }: ApiAppData) => {
  const dir = join(LibDir, "lib/typescript/components/auth/account"),
    content = `import React, { useEffect } from "react";
import { useDispatch } from "react-redux";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fakeAuthServer, renderWithStore, security, stubBrowser } from "@test/fakeAuthServer";
import { setUserdata } from "../../../state/User";
import { AccountModal } from "./AccountModal";
import { AccountSwitcher } from "./AccountSwitcher";

const account = (id: string, overrides = {}) => ({
    id,
    name: id,
    parent_account_id: null,
    depth: 0,
    role: "owner",
    inherited: false,
    ...overrides,
  }),
  SignedIn = ({ accounts, children }: React.PropsWithChildren<{ accounts: object[] }>) => {
    const dispatch = useDispatch();
    useEffect(() => {
      dispatch(setUserdata({ id: "u1", email: "me@example.com", accounts } as any));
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

test("one account shows no switcher; several list every account", async () => {
  const { unmount } = renderAs([account("Acme")], <AccountSwitcher />);
  expect(screen.queryByText("Acme")).toBeNull();
  unmount();

  renderAs(
    [account("Acme"), account("East", { parent_account_id: "Acme", depth: 1 })],
    <AccountSwitcher />,
  );
  await userEvent.click(await screen.findByRole("button", { name: /Acme/ }));
  expect(await screen.findByText("East")).toBeInTheDocument();
  expect(screen.getByText("Include sub-accounts")).toBeInTheDocument();
  expect(screen.getByText("New account")).toBeInTheDocument();
});

test("a plain member sees the members and no changes", async () => {
  fakeAuthServer({
    "GET /users/security": () => security(),
    "GET /accounts/Acme/members": () => ({ data: [member("boss@example.com", { role: "owner" })] }),
  });
  await openTeam(account("Acme", { role: "member" }));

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
  await openTeam(account("Acme", { role: "admin" }));

  expect(await screen.findByText("from a parent account")).toBeInTheDocument();
  expect(button("Remove")).toBeNull();
  expect(button("Transfer ownership")).toBeNull();
  expect(button("Delete account")).toBeNull();

  await userEvent.type(screen.getByLabelText("Member email"), "new@example.com");
  await userEvent.click(screen.getByRole("button", { name: "Add member" }));
  await waitFor(() =>
    expect(server.called("POST /accounts/Acme/members")[0]?.body).toEqual({
      email: "new@example.com",
      role: "member",
    }),
  );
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
  expect(await screen.findByText("There is no user with that email")).toBeInTheDocument();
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
  add_auth_account_switcher,
  add_auth_new_account_modal,
  add_auth_account_errors,
  add_auth_team_panel_test,
  add_auth_reload,
};
