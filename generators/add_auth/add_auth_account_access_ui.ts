/**
 * Writes the account access UI: the Access and Accounts panels, their list boxes and pickers, and the access requests.
 *
 * @module generators/add_auth/add_auth_account_access_ui
 * @example
 * ```ts
 * import { add_auth_account_access_ui } from "@/generators/add_auth/add_auth_account_access_ui";
 * await add_auth_account_access_ui(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFiles } from "..";
import { ApiAppData } from "../add_api";

const access_panel = (_appData: ApiAppData) => `/**
 * Profile panel for account admins, as three list boxes: the tags and the groups the current
 * account offers, each with Add and Remove, and its members, each with the access
 * they hold, edited in a modal with Add and Remove. The selected tag or group shows how far it reaches.
 *
 * A change to access that others hold asks for a reason, which they are emailed.
 *
 * Taking access away can end the admin's own, so the signed-in user is read again afterwards.
 * The modal only lists it for an account admin, and the server checks every request.
 *
 * @module components/auth/account/AccessPanel
 * @example
 * \`\`\`tsx
 * import { AccessPanel } from "@components/auth/account/AccessPanel";
 * <AccessPanel {...panelProps} />;
 * \`\`\`
 */
import React, { useCallback, useEffect, useState } from "react";
import { Button, Checkbox } from "antd";
import { LockOutlined } from "@ant-design/icons";
import { useDispatch, useSelector } from "react-redux";
import type { Dispatch } from "redux";
import {
  addAccess,
  createAccessGroup,
  deleteAccessGroup,
  getAccountAccess,
  giveAccess,
  removeAccess,
  takeAccess,
  updateAccess,
  updateAccessGroup,
  type AccessOffer,
  type AccountAccess,
  type GroupFields,
} from "../../../requests/AccountAccess";
import { requestCurrentUser } from "../../../requests/User";
import { selectCurrentAccount, selectUserdata } from "../../../state/User";
import { AddPicker } from "./AddPicker";
import { attemptAccount } from "./accountErrors";
import { GroupModal } from "./GroupModal";
import { ListBox } from "./ListBox";
import { MemberAccess } from "./MemberAccess";
import { PanelHeader, type PanelProps } from "./panel";
import { useReason } from "./useReason";

const NO_ACCESS: AccountAccess = { access: [], tags: [], groups: [], people: [] };

type Reach = { offer?: AccessOffer; onReach: (offer: AccessOffer, reach: object) => unknown };

const ReachChoices: React.FC<Reach> = ({ offer, onReach }) =>
  offer ? (
    <div className="list-box-reach">
      <Checkbox
        checked={offer.applies_to === "subaccounts"}
        onChange={(e) =>
          onReach(offer, { applies_to: e.target.checked ? "subaccounts" : "account" })
        }
      >
        Sub-accounts
      </Checkbox>
      <Checkbox
        checked={offer.members}
        onChange={(e) => onReach(offer, { members: e.target.checked })}
      >
        Members' data
      </Checkbox>
    </div>
  ) : null;

export const AccessPanel: React.FC<PanelProps> = () => {
  const dispatch = useDispatch<Dispatch>(),
    account = useSelector(selectCurrentAccount),
    id = account?.id as string,
    me = useSelector(selectUserdata)?.id,
    { ask, dialog } = useReason(),
    heldByOthers = (offer?: AccessOffer) => !!offer?.holders.some(({ user_id }) => user_id !== me),
    [offered, setAccess] = useState<AccountAccess>(NO_ACCESS),
    [tagPick, setTagPick] = useState<string | null>(null),
    [groupPick, setGroupPick] = useState<string | null>(null),
    [editing, setEditing] = useState<{ id: string | null; fields: GroupFields } | null>(null),
    { access, tags, groups, people } = offered,
    tagOffers = access.filter(({ tag_id }) => tag_id),
    groupOffers = access.filter(({ group_id }) => group_id),
    tagOffer = tagOffers.find((offer) => offer.id === tagPick),
    groupOffer = groupOffers.find((offer) => offer.id === groupPick),
    pickedGroup = groups.find((group) => group.id === groupOffer?.group_id),
    run = useCallback(
      (request: Promise<AccountAccess>) =>
        attemptAccount(request).then(
          (next) => {
            setAccess(next);
            return true;
          },
          () => false,
        ),
      [],
    ),
    runAsMe = (request: Promise<AccountAccess>) =>
      run(request)
        .then((done) => (done ? requestCurrentUser(dispatch) : null))
        .catch(() => null),
    reach = (offer: AccessOffer, change: object) =>
      heldByOthers(offer)
        ? ask({ title: \`Change how far \${offer.label} reaches?\` }, (reason) =>
            run(updateAccess(offer.id, change, reason)),
          )
        : run(updateAccess(offer.id, change)),
    offerNewGroup = (label: string) => (next: AccountAccess) => {
      const made = next.groups.find((group) => group.own && group.label === label);
      return made ? addAccess(id, { group_ids: [made.id] }) : Promise.resolve(next);
    },
    saveGroup = (fields: GroupFields) =>
      run(
        editing?.id
          ? updateAccessGroup(editing.id, fields)
          : createAccessGroup(id, fields).then(offerNewGroup(fields.label)),
      ).then((saved) => {
        if (saved) setEditing(null);
        return saved;
      }),
    removeTag = (offer: AccessOffer) => (reason: string) =>
      runAsMe(removeAccess(offer.id, reason)).then(() => setTagPick(null)),
    removeGroup = (offer: AccessOffer) => (reason: string) =>
      runAsMe(
        pickedGroup?.own
          ? deleteAccessGroup(offer.group_id as string, reason)
          : removeAccess(offer.id, reason),
      ).then(() => setGroupPick(null)),
    askToRemove = (offer: AccessOffer | undefined, remove: typeof removeTag) =>
      offer &&
      ask(
        {
          title: \`Remove \${offer.label}?\`,
          note: "Everyone holding it loses it.",
          needed: heldByOthers(offer),
          danger: true,
        },
        remove(offer),
      ),
    editGroup = () =>
      pickedGroup &&
      setEditing({
        id: pickedGroup.id,
        fields: { label: pickedGroup.label, tags: pickedGroup.tags },
      });

  useEffect(() => {
    run(getAccountAccess(id));
  }, [id, run]);

  return (
    <>
      <PanelHeader title="Access">
        Tags and groups {account?.name} offers, and who holds them. Select a tag or group to set how
        far it reaches; select a member and press Edit access to change theirs.
      </PanelHeader>
      <div className="access-editing" aria-label="Account being edited">
        <span className="access-editing-name">Editing {account?.name}</span>
        <span className="team-group-note">
          changes here apply to {account?.name} and, where Sub-accounts is ticked, the accounts
          under it
        </span>
      </div>
      <div className="list-boxes">
        <ListBox
          title="Tags"
          empty="No tags offered"
          selected={tagPick}
          onSelect={setTagPick}
          items={tagOffers.map((offer) => ({
            key: offer.id,
            label: offer.label,
            extra: offer.locked ? <LockOutlined aria-label="Always kept" /> : undefined,
          }))}
          buttons={
            <>
              <AddPicker
                label="Add tag"
                options={tags
                  .filter(({ name }) => !tagOffers.some(({ tag_id }) => tag_id === name))
                  .map(({ name }) => ({ value: name, label: name }))}
                onAdd={(tag) => run(addAccess(id, { tag_ids: [tag] }))}
              />
              <Button
                size="small"
                danger
                disabled={!tagOffer || tagOffer.locked}
                onClick={() => askToRemove(tagOffer, removeTag)}
              >
                Remove tag
              </Button>
            </>
          }
        >
          <ReachChoices offer={tagOffer} onReach={reach} />
        </ListBox>
        <ListBox
          title="Groups"
          empty="No groups offered"
          selected={groupPick}
          onSelect={setGroupPick}
          items={groupOffers.map((offer) => ({
            key: offer.id,
            label: offer.label,
            extra: (
              <span className="list-box-note">
                {groups.find((group) => group.id === offer.group_id)?.tags.join(", ")}
              </span>
            ),
          }))}
          buttons={
            <>
              <Button
                size="small"
                onClick={() => setEditing({ id: null, fields: { label: "", tags: [] } })}
              >
                New group
              </Button>
              <AddPicker
                label="Add group"
                options={groups
                  .filter((group) => !groupOffers.some(({ group_id }) => group_id === group.id))
                  .map((group) => ({ value: group.id, label: group.label }))}
                onAdd={(group) => run(addAccess(id, { group_ids: [group] }))}
              />
              <Button size="small" disabled={!pickedGroup?.own} onClick={editGroup}>
                Edit group
              </Button>
              <Button
                size="small"
                danger
                disabled={!groupOffer}
                onClick={() => askToRemove(groupOffer, removeGroup)}
              >
                Remove group
              </Button>
            </>
          }
        >
          <ReachChoices offer={groupOffer} onReach={reach} />
        </ListBox>
        <MemberAccess
          access={access}
          people={people}
          me={me}
          onGive={(offer, user, reason) => run(giveAccess(offer, user, reason))}
          onTake={(offer, user, reason) => runAsMe(takeAccess(offer, user, reason))}
        />
      </div>
      <GroupModal
        group={editing?.fields || null}
        editing={!!editing?.id}
        held={heldByOthers(groupOffer)}
        tags={tags}
        onSave={saveGroup}
        onCancel={() => setEditing(null)}
      />
      {dialog}
    </>
  );
};
`;

const access_panel_test = (_appData: ApiAppData) => `import React, { useEffect } from "react";
import { useDispatch } from "react-redux";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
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

const boss = { user_id: "u1", email: "boss@example.com" },
  ada = { user_id: "u2", email: "ada@example.com" },
  offer = (overrides = {}) => ({
    id: "o1",
    tag_id: "reports",
    group_id: null,
    label: "reports",
    applies_to: "account",
    members: false,
    locked: false,
    holders: [],
    ...overrides,
  }),
  locked = offer({
    id: "o0",
    tag_id: "account_admin",
    label: "account_admin",
    applies_to: "subaccounts",
    locked: true,
    holders: [{ ...boss, expires_at: null }],
  }),
  state = (overrides = {}) => ({
    data: {
      access: [locked],
      tags: [
        { name: "reports", desc: "Read reports" },
        { name: "billing", desc: null },
      ],
      groups: [
        { id: "team", label: "team", tags: ["reports"], own: false },
        { id: "g1", label: "Finance", tags: ["billing"], own: true },
      ],
      people: [boss, ada],
      ...overrides,
    },
  }),
  withOffer = (overrides = {}) => state({ access: [locked, offer(overrides)] }),
  signedOut = () => ({ data: { ...boss, id: "u1", accounts: [] } }),
  SignedIn = ({ admin, children }: React.PropsWithChildren<{ admin: boolean }>) => {
    const dispatch = useDispatch();
    useEffect(() => {
      const account = { id: "Acme", name: "Acme", parent_account_id: null, depth: 0 };
      dispatch(
        setUserdata({
          ...boss,
          id: "u1",
          accounts: [{ ...account, role: "member", inherited: false, admin }],
          current_account_id: account.id,
        } as any),
      );
    }, [dispatch, admin]);
    return children;
  },
  open = async (routes = {}, admin = true) => {
    const server = fakeAuthServer({
      "GET /users/security": () => security(),
      "GET /accounts/Acme/access": () => state(),
      ...routes,
    });
    renderWithStore(
      <SignedIn admin={admin}>
        <AccountModal visible onCancel={() => null} />
      </SignedIn>,
    );
    await screen.findByRole("menuitem", { name: /Team/ });
    return server;
  },
  openAccess = async (routes = {}) => {
    const server = await open(routes);
    await userEvent.click(await screen.findByRole("menuitem", { name: /Access/ }));
    await within(await screen.findByRole("listbox", { name: "Tags" })).findByRole("option", {
      name: /account_admin/,
    });
    return server;
  },
  box = (name: string) => within(screen.getByRole("listbox", { name })),
  dropdownOption = async (combobox: string, option: RegExp) => {
    fireEvent.mouseDown(await screen.findByRole("combobox", { name: combobox }));
    const options = await screen.findAllByText(option, {
      selector: ".ant-select-item-option-content",
    });
    await userEvent.click(options[options.length - 1]);
  },
  pick = async (button: string, option: RegExp) => {
    await userEvent.click(screen.getByRole("button", { name: button }));
    await dropdownOption(button, option);
    const adds = screen.getAllByRole("button", { name: "Add" });
    await userEvent.click(adds[adds.length - 1]);
  },
  confirm = async (button: string) => {
    await userEvent.click(screen.getByRole("button", { name: button }));
    await userEvent.click(await screen.findByRole("button", { name: "Confirm" }));
  },
  openMember = async (email: RegExp) => {
    await userEvent.click(box("Members").getByText(email));
    await userEvent.click(screen.getByRole("button", { name: "Edit access" }));
    return within(await screen.findByRole("list", { name: "Access held" }));
  };

beforeEach(() => {
  localStorage.clear();
  stubBrowser();
});

test("only an account admin sees it", async () => {
  const server = await open({}, false);
  expect(screen.queryByRole("menuitem", { name: /Access/ })).toBeNull();
  expect(server.called("GET /accounts/Acme/access")).toHaveLength(0);
});

test("three list boxes: tags, groups and members", async () => {
  await openAccess();
  expect(box("Tags").getByRole("option", { name: /account_admin/ })).toBeInTheDocument();
  expect(box("Groups").getByText("No groups offered")).toBeInTheDocument();
  expect(box("Members").getByText(/ada@example.com/)).toBeInTheDocument();
});

test("the default admin tag is locked: it cannot be removed", async () => {
  await openAccess();
  await userEvent.click(box("Tags").getByRole("option", { name: /account_admin/ }));
  expect(screen.getByRole("button", { name: "Remove tag" })).toBeDisabled();
});

test("a tag is added from the Add dropdown, its reach changes, and it is removed", async () => {
  const server = await openAccess({
    "POST /accounts/Acme/access": () => [201, withOffer()],
    "PATCH /account_access/o1": () => withOffer({ applies_to: "subaccounts" }),
    "DELETE /account_access/o1": () => state(),
    "GET /users/settings": signedOut,
  });
  await pick("Add tag", /^reports$/);
  expect(server.called("POST /accounts/Acme/access")[0].body).toEqual({ tag_ids: ["reports"] });

  await userEvent.click(await box("Tags").findByRole("option", { name: /reports/ }));
  await userEvent.click(screen.getByRole("checkbox", { name: "Sub-accounts" }));
  expect(server.called("PATCH /account_access/o1")[0].body).toEqual({
    applies_to: "subaccounts",
  });

  await confirm("Remove tag");
  await waitFor(() => expect(server.called("DELETE /account_access/o1")).toHaveLength(1));
});

test("a new group is created and offered; own groups edit and delete", async () => {
  const group = offer({ id: "o2", tag_id: null, group_id: "g1", label: "Finance" }),
    server = await openAccess({
      "POST /accounts/Acme/access_groups": () => [201, state()],
      "POST /accounts/Acme/access": () => [201, state({ access: [locked, group] })],
      "PUT /account_access_groups/g1": () => state({ access: [locked, group] }),
      "DELETE /account_access_groups/g1": () => state(),
      "GET /users/settings": signedOut,
    });
  await userEvent.click(screen.getByRole("button", { name: "New group" }));
  await userEvent.type(await screen.findByLabelText("Group name"), "Finance");
  await dropdownOption("Tags in the group", /^billing$/);
  await userEvent.click(screen.getByRole("button", { name: "Create group" }));
  await waitFor(() =>
    expect(server.called("POST /accounts/Acme/access")[0].body).toEqual({ group_ids: ["g1"] }),
  );
  expect(server.called("POST /accounts/Acme/access_groups")[0].body).toEqual({
    label: "Finance",
    tags: ["billing"],
  });

  await userEvent.click(await box("Groups").findByRole("option", { name: /Finance/ }));
  await userEvent.click(screen.getByRole("button", { name: "Edit group" }));
  await userEvent.click(await screen.findByRole("button", { name: "Save group" }));
  await waitFor(() => expect(server.called("PUT /account_access_groups/g1")).toHaveLength(1));

  await confirm("Remove group");
  await waitFor(() => expect(server.called("DELETE /account_access_groups/g1")).toHaveLength(1));
});

test("a developer's group is added from the dropdown and cannot be edited", async () => {
  const group = offer({ id: "o2", tag_id: null, group_id: "team", label: "team" }),
    server = await openAccess({
      "POST /accounts/Acme/access": () => [201, state({ access: [locked, group] })],
    });
  await pick("Add group", /^team$/);
  expect(server.called("POST /accounts/Acme/access")[0].body).toEqual({ group_ids: ["team"] });
  await userEvent.click(await box("Groups").findByRole("option", { name: /team/ }));
  expect(screen.getByRole("button", { name: "Edit group" })).toBeDisabled();
});

test("a member's dropdown lists their access with add and remove", async () => {
  const server = await openAccess({
    "GET /accounts/Acme/access": () => withOffer(),
    "PUT /account_access/o1/users/u2": () => withOffer({ holders: [{ ...ada, expires_at: null }] }),
    "DELETE /account_access/o1/users/u2": () => withOffer(),
    "GET /users/settings": signedOut,
  }),
    held = await openMember(/ada@example.com/);
  expect(held.getByText("No access")).toBeInTheDocument();
  await pick("Add access", /^reports$/);
  await giveReason("Does the books");
  await waitFor(() =>
    expect(server.called("PUT /account_access/o1/users/u2")[0]?.body).toEqual({
      reason: "Does the books",
    }),
  );
  await userEvent.click(await held.findByRole("button", { name: "Remove" }));
  await giveReason("No longer does");
  await waitFor(() => expect(server.called("DELETE /account_access/o1/users/u2")).toHaveLength(1));
});

test("changing access that others hold needs a reason", async () => {
  const held = withOffer({ holders: [{ ...ada, expires_at: null }] }),
    server = await openAccess({
      "GET /accounts/Acme/access": () => held,
      "PATCH /account_access/o1": () => held,
      "DELETE /account_access/o1": () => state(),
      "GET /users/settings": signedOut,
    });
  await userEvent.click(await box("Tags").findByRole("option", { name: /reports/ }));
  await userEvent.click(screen.getByRole("checkbox", { name: "Sub-accounts" }));
  await giveReason("Whole group");
  expect(server.called("PATCH /account_access/o1")[0].body).toEqual({
    applies_to: "subaccounts",
    reason: "Whole group",
  });
  await userEvent.click(screen.getByRole("button", { name: "Remove tag" }));
  expect(await screen.findByRole("button", { name: "Confirm" })).toBeDisabled();
  await giveReason("Not used");
  await waitFor(() =>
    expect(server.called("DELETE /account_access/o1")[0]?.body).toEqual({ reason: "Not used" }),
  );
});

test("a refused change shows a sentence", async () => {
  await openAccess({ "POST /accounts/Acme/access": () => [422, { error: "unknown_tag" }] });
  await pick("Add tag", /^reports$/);
  expect(await screen.findByText("One of those tags does not exist")).toBeInTheDocument();
});

test("an admin who gives up their own admin access loses the panel", async () => {
  const mine = (holders: object[]) =>
      state({ access: [locked, offer({ tag_id: "account_admin", label: "extra", holders })] }),
    server = await openAccess({
      "GET /accounts/Acme/access": () => mine([{ ...boss, expires_at: null }]),
      "DELETE /account_access/o1/users/u1": () => mine([]),
      "GET /users/settings": () => ({
        data: {
          ...boss,
          id: "u1",
          accounts: [{ id: "Acme", name: "Acme", role: "member", admin: false, depth: 0 }],
        },
      }),
    }),
    held = await openMember(/boss@example.com/),
    extra = (await held.findByText("extra")).closest("li") as HTMLElement;
  await userEvent.click(within(extra).getByRole("button", { name: "Remove" }));
  await userEvent.click(await screen.findByRole("button", { name: "Confirm" }));
  await waitFor(() => expect(screen.queryByRole("menuitem", { name: /Access/ })).toBeNull());
  expect(server.called("GET /users/settings").length).toBeGreaterThan(0);
});

test("expired access says so and can be added again", async () => {
  const _server = await openAccess({
    "GET /accounts/Acme/access": () =>
      withOffer({ holders: [{ ...ada, expires_at: "2000-01-01T00:00:00Z" }] }),
  }),
    held = await openMember(/ada@example.com/);
  expect(held.getByText(/reports \\(expired/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Add access" }));
  fireEvent.mouseDown(await screen.findByRole("combobox", { name: "Add access" }));
  expect(
    await screen.findByText("reports", { selector: ".ant-select-item-option-content" }),
  ).toBeInTheDocument();
});
`;

const tag_select = (_appData: ApiAppData) => `/**
 * Listbox for choosing several account access tags. Form.Item supplies the value and onChange.
 *
 * @module components/auth/account/TagSelect
 * @example
 * \`\`\`tsx
 * import { TagSelect } from "./TagSelect";
 * <Form.Item name="tags" label="Tags">
 *   <TagSelect tags={tags} />
 * </Form.Item>;
 * \`\`\`
 */
import React from "react";
import { Select, type SelectProps } from "antd";
import type { AccountAccess } from "../../../requests/AccountAccess";

type Props = SelectProps<string[]> & { tags: AccountAccess["tags"] };

export const TagSelect: React.FC<Props> = ({ tags, ...props }) => (
  <Select
    mode="multiple"
    placeholder="Choose tags"
    options={tags.map(({ name, desc }) => ({ value: name, label: name, title: desc || name }))}
    {...props}
  />
);
`;

const accounts_panel = (_appData: ApiAppData) => `/**
 * Profile panel listing the accounts the user can act in as a searchable table, each account right
 * above its own sub-accounts. Work here switches the account the app acts in; Edit, only on accounts
 * the user is an admin of, switches to the account and opens Team, where it is renamed, moved, transferred or deleted.
 *
 * @module components/auth/account/AccountsPanel
 * @example
 * \`\`\`tsx
 * import { AccountsPanel } from "@components/auth/account/AccountsPanel";
 * <AccountsPanel {...panelProps} />;
 * \`\`\`
 */
import React, { useState } from "react";
import { Button, Input, Switch, Table, Tag } from "antd";
import { useDispatch, useSelector } from "react-redux";
import type { Dispatch } from "redux";
import { switchAccount } from "../../../requests/User";
import {
  descendantIds,
  selectAccounts,
  selectCurrentAccount,
  selectIncludeSubAccounts,
} from "../../../state/User";
import { reloadPage } from "../../../utils/reload";
import { NewAccountModal } from "./NewAccountModal";
import { PanelHeader, type PanelProps } from "./panel";
import "./account.css";

export const AccountsPanel: React.FC<PanelProps> = ({ go }) => {
  const dispatch = useDispatch<Dispatch>(),
    accounts = useSelector(selectAccounts),
    current = useSelector(selectCurrentAccount),
    includeSubAccounts = useSelector(selectIncludeSubAccounts),
    [creating, setCreating] = useState(false),
    [search, setSearch] = useState(""),
    currentId = current?.id as string,
    parentName = (id: string | null | undefined) =>
      accounts.find((account) => account.id === id)?.name || "—",
    shown = accounts.filter(({ name }) =>
      (name || "").toLowerCase().includes(search.toLowerCase()),
    ),
    ancestors = (id: string) =>
      shown.filter((above) => descendantIds(accounts, above.id as string).includes(id)),
    parentOf = (id: string) => ancestors(id).at(-1)?.id ?? null,
    isLast = (id: string) => {
      const index = shown.findIndex((row) => row.id === id),
        parent = parentOf(id);
      return !shown.slice(index + 1).some((row) => parentOf(row.id as string) === parent);
    },
    lines = (id: string) => {
      const chain = [
        ...ancestors(id)
          .slice(1)
          .map(({ id: above }) => above as string),
        id,
      ];
      return chain.map((link, level) => {
        const last = isLast(link);
        switch (true) {
          case level < chain.length - 1:
            return last ? "blank" : "pipe";
          default:
            return last ? "elbow" : "tee";
        }
      });
    },
    choose = (id: string, options?: { includeSubAccounts?: boolean }) =>
      switchAccount(dispatch, id, options).then(reloadPage),
    edit = (id: string) => {
      if (id === currentId) return go("team");
      sessionStorage.setItem("immutable_profile_section", "team");
      choose(id);
    };

  return (
    <>
      <PanelHeader title="Accounts">
        {current ? \`You are working in \${current.name}.\` : "You have no account yet."}
        {current && (
          <label className="account-sub-switch">
            <Switch
              size="small"
              aria-label="Include sub-accounts"
              checked={includeSubAccounts}
              onChange={(on) => choose(currentId, { includeSubAccounts: on })}
            />
            Include sub-accounts
          </label>
        )}
      </PanelHeader>
      <div className="row-between">
        <Input
          aria-label="Search accounts"
          placeholder="Search accounts"
          allowClear
          className="account-search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Button onClick={() => setCreating(true)}>+ New account</Button>
      </div>
      <Table
        className="account-table"
        size="small"
        pagination={false}
        scroll={{ y: 320 }}
        dataSource={shown}
        rowKey={({ id }) => id as string}
        rowClassName={({ id }) => (id === currentId ? "account-table-current" : "")}
        columns={[
          {
            title: "Account",
            key: "name",
            onCell: ({ id }) => ({
              className: "account-tree-cell",
              style: {
                "--indent": \`\${ancestors(id as string).length * 20}px\`,
              } as React.CSSProperties,
            }),
            render: (_, { id, name }) => (
              <>
                {ancestors(id as string).length > 0 &&
                  lines(id as string).map((line, level) => (
                    <span
                      key={level}
                      className={\`account-tree-line \${line}\`}
                      style={{ left: level * 20 }}
                    />
                  ))}
                {id === currentId ? <strong>{name}</strong> : name}
                {id === currentId && <Tag className="account-current-tag">current</Tag>}
              </>
            ),
          },
          {
            title: "Parent",
            key: "parent",
            render: (_, { parent_account_id }) => parentName(parent_account_id),
          },
          {
            title: "Your role",
            key: "role",
            render: (_, { role, admin }) => (admin && role !== "owner" ? \`\${role}, admin\` : role),
          },
          {
            title: "",
            key: "actions",
            align: "right",
            render: (_, { id, admin }) => (
              <span className="account-row-actions">
                {id !== currentId && (
                  <Button size="small" onClick={() => choose(id as string)}>
                    Work here
                  </Button>
                )}
                {admin && (
                  <Button size="small" onClick={() => edit(id as string)}>
                    Edit
                  </Button>
                )}
              </span>
            ),
          },
        ]}
      />
      <NewAccountModal visible={creating} onCancel={() => setCreating(false)} />
    </>
  );
};
`;

const add_picker = (_appData: ApiAppData) => `/**
 * An Add button whose dropdown lists what can be added, with its own Add button.
 *
 * @module components/auth/account/AddPicker
 * @example
 * \`\`\`tsx
 * import { AddPicker } from "./AddPicker";
 * <AddPicker label="Add tag" options={[{ value: "reports", label: "reports" }]} onAdd={offer} />;
 * \`\`\`
 */
import React, { useState } from "react";
import { Button, Popover, Select } from "antd";

type Option = { value: string; label: string };

type Props = {
  label: string;
  options: Option[];
  onAdd: (value: string) => Promise<unknown>;
};

export const AddPicker: React.FC<Props> = ({ label, options, onAdd }) => {
  const [open, setOpen] = useState(false),
    [value, setValue] = useState<string | undefined>(),
    add = () =>
      value &&
      onAdd(value).then(() => {
        setValue(undefined);
        setOpen(false);
      });

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      trigger="click"
      placement="bottomLeft"
      content={
        <div className="add-picker">
          <Select
            aria-label={label}
            className="add-picker-select"
            placeholder="Choose"
            options={options}
            value={value}
            onChange={setValue}
            showSearch
            optionFilterProp="label"
            getPopupContainer={(node) => node.parentElement || document.body}
          />
          <Button type="primary" disabled={!value} onClick={add}>
            Add
          </Button>
        </div>
      }
    >
      <Button size="small" disabled={options.length === 0}>
        {label}
      </Button>
    </Popover>
  );
};
`;

const group_modal = (_appData: ApiAppData) => `/**
 * Modal that names an account group and picks its tags, for a new group or an edit. An edit asks
 * for a reason, as the people who hold the group are emailed it.
 *
 * @module components/auth/account/GroupModal
 * @example
 * \`\`\`tsx
 * import { GroupModal } from "./GroupModal";
 * <GroupModal group={{ label: "", tags: [] }} tags={tags} onSave={save} onCancel={close} />;
 * \`\`\`
 */
import React from "react";
import { Form, Input, Modal } from "antd";
import type { AccountAccess, GroupFields } from "../../../requests/AccountAccess";
import { ReasonField } from "./ReasonField";
import { TagSelect } from "./TagSelect";

type Props = {
  group: GroupFields | null;
  editing: boolean;
  held?: boolean;
  tags: AccountAccess["tags"];
  onSave: (group: GroupFields) => Promise<boolean>;
  onCancel: () => void;
};

export const GroupModal: React.FC<Props> = ({
  group,
  editing,
  held = false,
  tags,
  onSave,
  onCancel,
}) => {
  const [form] = Form.useForm<GroupFields>();

  return (
    <Modal
      title={editing ? "Edit group" : "New group"}
      open={!!group}
      okText={editing ? "Save group" : "Create group"}
      onOk={() => form.validateFields().then(onSave)}
      onCancel={onCancel}
      destroyOnHidden
      rootClassName="auth-modal"
    >
      <Form form={form} layout="vertical" initialValues={group || undefined} preserve={false}>
        <Form.Item
          name="label"
          label="Group name"
          rules={[{ required: true, whitespace: true, max: 120 }]}
        >
          <Input />
        </Form.Item>
        <Form.Item name="tags" label="Tags in the group" rules={[{ required: true }]}>
          <TagSelect tags={tags} />
        </Form.Item>
        {editing && <ReasonField needed={held} />}
      </Form>
    </Modal>
  );
};
`;

const list_box = (_appData: ApiAppData) => `/**
 * A bordered, always-open, scrolling list with one row per item: click a row to select it, and
 * the buttons under the box act on the selection.
 *
 * @module components/auth/account/ListBox
 * @example
 * \`\`\`tsx
 * import { ListBox } from "./ListBox";
 * <ListBox title="Tags" items={[{ key: "reports", label: "reports" }]} selected={key} onSelect={setKey}
 *   buttons={<Button>Add</Button>} />;
 * \`\`\`
 */
import React from "react";
import { Typography } from "antd";

export type ListBoxItem = { key: string; label: React.ReactNode; extra?: React.ReactNode };

type Props = {
  title: string;
  items: ListBoxItem[];
  selected?: string | null;
  onSelect?: (key: string) => void;
  empty?: string;
  buttons?: React.ReactNode;
  children?: React.ReactNode;
};

export const ListBox: React.FC<Props> = ({
  title,
  items,
  selected,
  onSelect = () => null,
  empty = "Nothing yet",
  buttons,
  children,
}) => (
  <section className="list-box-column" aria-label={title}>
    <Typography.Title level={5}>{title}</Typography.Title>
    <ul className="list-box" role="listbox" aria-label={title}>
      {items.length === 0 && <li className="list-box-empty">{empty}</li>}
      {items.map(({ key, label, extra }) => (
        <li
          key={key}
          role="option"
          aria-selected={key === selected}
          className={key === selected ? "list-box-row selected" : "list-box-row"}
          onClick={() => onSelect(key)}
        >
          <span className="list-box-label">{label}</span>
          {extra}
        </li>
      ))}
    </ul>
    {children}
    <div className="list-box-buttons">{buttons}</div>
  </section>
);
`;

const member_access = (_appData: ApiAppData) => `/**
 * The members list box of the Access panel: select a member and press Edit access to open a modal
 * listing the access they hold, each with Remove, and an Add for the access the account offers.
 * Both ask for a reason, unless the member is the signed-in user.
 *
 * @module components/auth/account/MemberAccess
 * @example
 * \`\`\`tsx
 * import { MemberAccess } from "./MemberAccess";
 * <MemberAccess access={access} people={people} me={me} onGive={give} onTake={take} />;
 * \`\`\`
 */
import React, { useState } from "react";
import { Button, Modal } from "antd";
import type { AccessOffer, Person } from "../../../requests/AccountAccess";
import { AddPicker } from "./AddPicker";
import { ListBox } from "./ListBox";
import { useReason } from "./useReason";

type Props = {
  access: AccessOffer[];
  people: Person[];
  me?: string | null;
  onGive: (offer: string, user: string, reason: string) => unknown;
  onTake: (offer: string, user: string, reason: string) => unknown;
};

const expired = (at: string | null) => !!at && new Date(at) < new Date(),
  day = (at: string) => new Date(at).toLocaleDateString(),
  until = (at: string | null) => {
    switch (true) {
      case !at:
        return "";
      case expired(at):
        return \` (expired \${day(at as string)})\`;
      default:
        return \` (until \${day(at as string)})\`;
    }
  },
  holding = (offer: AccessOffer, user: string) =>
    offer.holders.find(({ user_id }) => user_id === user);

export const MemberAccess: React.FC<Props> = ({ access, people, me, onGive, onTake }) => {
  const [picked, setPicked] = useState<string | null>(null),
    [editing, setEditing] = useState(false),
    member = people.find(({ user_id }) => user_id === picked),
    user = picked as string,
    { ask, dialog } = useReason(),
    needed = user !== me,
    held = access.filter((offer) => holding(offer, user)),
    givable = access.filter(
      (offer) => !holding(offer, user) || expired(holding(offer, user)?.expires_at ?? null),
    );

  return (
    <div className="list-box-wide">
      <ListBox
        title="Members"
        empty="No members"
        selected={picked}
        onSelect={setPicked}
        items={people.map(({ user_id, email }) => ({
          key: user_id,
          label: email,
          extra: (
            <span className="list-box-note">
              {access
                .filter((offer) => holding(offer, user_id))
                .map(({ label }) => label)
                .join(", ")}
            </span>
          ),
        }))}
        buttons={
          <Button size="small" disabled={!member} onClick={() => setEditing(true)}>
            Edit access
          </Button>
        }
      />
      <Modal
        title={\`Access for \${member?.email}\`}
        open={editing && !!member}
        onCancel={() => setEditing(false)}
        footer={null}
        rootClassName="auth-modal"
      >
        <ul className="member-access-list" aria-label="Access held">
          {held.length === 0 && <li className="list-box-empty">No access</li>}
          {held.map((offer) => (
            <li key={offer.id}>
              <span>
                {offer.label}
                {until(holding(offer, user)?.expires_at ?? null)}
              </span>
              <Button
                size="small"
                danger
                onClick={() =>
                  ask({ title: \`Remove \${offer.label}?\`, needed, danger: true }, (reason) =>
                    onTake(offer.id, user, reason),
                  )
                }
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
        <AddPicker
          label="Add access"
          options={givable.map(({ id, label }) => ({ value: id, label }))}
          onAdd={(offer) =>
            Promise.resolve(
              ask({ title: \`Give access to \${member?.email}?\`, needed }, (reason) =>
                onGive(offer, user, reason),
              ),
            )
          }
        />
      </Modal>
      {dialog}
    </div>
  );
};
`;

const account_access_requests = (_appData: ApiAppData) => `/**
 * Requests for what an account offers its people: access tags and groups, how far each reaches,
 * who holds it, and the account's own groups. The server needs account_admin for all of them, and
 * answers each change with the account's whole access.
 *
 * @module requests/AccountAccess
 * @example
 * \`\`\`ts
 * import { addAccess, getAccountAccess } from "@requests/AccountAccess";
 * const access = await addAccess(accountId, { tag_ids: ["reports"], applies_to: "subaccounts" });
 * \`\`\`
 */
import { api } from "./Passkeys";

type Person = { user_id: string; email: string };
type AppliesTo = "account" | "subaccounts";
type AccessReach = { applies_to: AppliesTo; members: boolean };

/** A tag or a group the account offers. locked: the account_admin every account keeps */
type AccessOffer = AccessReach & {
  id: string;
  tag_id: string | null;
  group_id: string | null;
  label: string;
  locked: boolean;
  holders: (Person & { expires_at: string | null })[];
};

/** own: made by this account, so its admins may change it */
type AccessGroup = { id: string; label: string; tags: string[]; own: boolean };

type AccountAccess = {
  access: AccessOffer[];
  tags: { name: string; desc: string | null }[];
  groups: AccessGroup[];
  people: Person[];
};

type NewAccess = Partial<AccessReach> & { tag_ids?: string[]; group_ids?: string[] };
/** reason: why it changes; everyone who holds the access is emailed it */
type GroupFields = { label: string; tags: string[]; reason?: string };

const request = (route: string, method?: string, body?: object): Promise<AccountAccess> =>
  api(route, method, body).then((res) => res.data);

const getAccountAccess = (id: string) => request(\`accounts/\${id}/access\`);
const addAccess = (id: string, attrs: NewAccess) => request(\`accounts/\${id}/access\`, "POST", attrs);
const updateAccess = (id: string, reach: Partial<AccessReach>, reason?: string) =>
  request(\`account_access/\${id}\`, "PATCH", { ...reach, reason });
const removeAccess = (id: string, reason?: string) =>
  request(\`account_access/\${id}\`, "DELETE", { reason });
const giveAccess = (id: string, user_id: string, reason?: string) =>
  request(\`account_access/\${id}/users/\${user_id}\`, "PUT", { reason });
const takeAccess = (id: string, user_id: string, reason?: string) =>
  request(\`account_access/\${id}/users/\${user_id}\`, "DELETE", { reason });
const createAccessGroup = (id: string, group: GroupFields) =>
  request(\`accounts/\${id}/access_groups\`, "POST", group);
const updateAccessGroup = (id: string, group: GroupFields) =>
  request(\`account_access_groups/\${id}\`, "PUT", group);
const deleteAccessGroup = (id: string, reason?: string) =>
  request(\`account_access_groups/\${id}\`, "DELETE", { reason });

export {
  getAccountAccess,
  addAccess,
  updateAccess,
  removeAccess,
  giveAccess,
  takeAccess,
  createAccessGroup,
  updateAccessGroup,
  deleteAccessGroup,
};
export type {
  AccessGroup,
  AccessOffer,
  AccessReach,
  AccountAccess,
  GroupFields,
  NewAccess,
  Person,
};
`;

/** Writes every file of this part of auth */
const add_auth_account_access_ui = (appData: ApiAppData) => {
  const { LibDir, AuthAccountUiDir } = appData;

  return generateFiles(
    [
      [AuthAccountUiDir, "AccessPanel.tsx", access_panel(appData)],
      [AuthAccountUiDir, "AccessPanel.test.tsx", access_panel_test(appData)],
      [AuthAccountUiDir, "TagSelect.tsx", tag_select(appData)],
      [AuthAccountUiDir, "AccountsPanel.tsx", accounts_panel(appData)],
      [AuthAccountUiDir, "AddPicker.tsx", add_picker(appData)],
      [AuthAccountUiDir, "GroupModal.tsx", group_modal(appData)],
      [AuthAccountUiDir, "ListBox.tsx", list_box(appData)],
      [AuthAccountUiDir, "MemberAccess.tsx", member_access(appData)],
      [
        join(LibDir, "lib/typescript/requests"),
        "AccountAccess.tsx",
        account_access_requests(appData),
      ],
    ],
    "add_auth_account_access_ui",
  );
};

export { add_auth_account_access_ui };
