/**
 * Writes the UI of admin changes: the dialog that asks why, the Notices and Log panels, the appeal form and the view a locked user gets at sign-in.
 *
 * @module generators/add_auth/add_auth_appeals_ui
 * @example
 * ```ts
 * import { add_auth_appeals_ui } from "@/generators/add_auth/add_auth_appeals_ui";
 * await add_auth_appeals_ui(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFiles } from "..";
import { ApiAppData } from "../add_api";
import { MAX_MESSAGE, MAX_REASON, PAGE_SIZE } from "./admin_log_limits";

const use_reason = () => `/**
 * Asks for the reason of a change before it is made. Everyone the change affects is emailed the
 * reason, so it is required unless it only affects the person making it.
 *
 * @module components/auth/account/useReason
 * @example
 * \`\`\`tsx
 * const { ask, dialog } = useReason();
 * ask({ title: "Remove Ada?" }, (reason) => removeAccountMember(id, ada, reason));
 * return <>{dialog}</>;
 * \`\`\`
 */
import { useState } from "react";
import { Form, Modal } from "antd";
import { ReasonField } from "./ReasonField";

type Question = { title: string; note?: string; needed?: boolean; danger?: boolean };
type Change = (reason: string) => unknown;
type Asked = Question & { change: Change };

export const useReason = () => {
  const [asked, setAsked] = useState<Asked | null>(null),
    [form] = Form.useForm<{ reason?: string }>(),
    reason: string = (Form.useWatch("reason", form) || "").trim(),
    close = () => setAsked(null),
    confirm = () => {
      close();
      asked?.change(reason);
    },
    needed = asked?.needed ?? true;

  return {
    ask: (question: Question, change: Change) => {
      form.resetFields();
      setAsked({ ...question, change });
    },
    dialog: (
      <Modal
        title={asked?.title}
        open={!!asked}
        okText="Confirm"
        okButtonProps={{ danger: asked?.danger, disabled: needed && !reason }}
        onOk={confirm}
        onCancel={close}
        destroyOnHidden
        rootClassName="auth-modal"
      >
        {asked?.note && <p>{asked.note}</p>}
        <Form form={form} layout="vertical" preserve={false}>
          <ReasonField needed={needed} autoFocus />
        </Form>
      </Modal>
    ),
  };
};
`;

const reason_field = () => `/**
 * The form field for why a change is made, which everyone it affects is emailed.
 *
 * @module components/auth/account/ReasonField
 * @example
 * \`\`\`tsx
 * import { ReasonField } from "./ReasonField";
 * <Form><ReasonField needed /></Form>;
 * \`\`\`
 */
import React from "react";
import { Form, Input } from "antd";

const MAX_REASON = ${MAX_REASON};

type Props = { needed: boolean; autoFocus?: boolean };

export const ReasonField: React.FC<Props> = ({ needed, autoFocus = false }) => (
  <Form.Item
    name="reason"
    label={needed ? "Reason" : "Reason (optional)"}
    extra="Sent to everyone this affects."
    rules={[{ required: needed, whitespace: true, message: "Say why" }]}
  >
    <Input.TextArea
      maxLength={MAX_REASON}
      autoSize={{ minRows: 2, maxRows: 6 }}
      autoFocus={autoFocus}
    />
  </Form.Item>
);
`;

const appeal_form = () => `/**
 * Where an appeal stands, and the form to make one: for a notice in the profile, or for a lock
 * at sign-in.
 *
 * @module components/auth/account/AppealForm
 * @example
 * \`\`\`tsx
 * import { AppealForm } from "./AppealForm";
 * <AppealForm appeal={notice.appeal} onAppeal={(message) => appealNotice(notice.id, message)} />;
 * \`\`\`
 */
import React from "react";
import { Alert, Button, Form, Input } from "antd";
import type { Appeal } from "../../../requests/AdminLog";

const MAX_MESSAGE = ${MAX_MESSAGE};

const standing: Record<Appeal["status"], { title: string; type: "info" | "success" | "warning" }> =
  {
    open: { title: "Your appeal is waiting for an admin", type: "info" },
    reinstated: { title: "Your appeal was granted", type: "success" },
    declined: { title: "Your appeal was declined", type: "warning" },
    closed: { title: "Your appeal was closed: the account is gone", type: "info" },
  };

type Props = {
  appeal: Appeal | null;
  appealable?: boolean;
  onAppeal: (message: string) => Promise<unknown>;
};

/** A declined appeal can be made again, so its answer stays above the form. */
export const AppealForm: React.FC<Props> = ({ appeal, appealable = true, onAppeal }) => {
  const [form] = Form.useForm<{ message: string }>(),
    send = ({ message }: { message: string }) =>
      onAppeal(message).then(
        () => form.resetFields(),
        () => null,
      );

  return (
    <>
      {appeal && (
        <Alert
          type={standing[appeal.status].type}
          message={standing[appeal.status].title}
          description={appeal.decision_reason || appeal.message}
          showIcon
        />
      )}
      {appealable && appeal?.status !== "open" && (
        <Form form={form} layout="vertical" onFinish={send} className="appeal-form">
          <Form.Item
            name="message"
            label="Appeal"
            rules={[{ required: true, whitespace: true, message: "Say why this should be undone" }]}
          >
            <Input.TextArea maxLength={MAX_MESSAGE} autoSize={{ minRows: 2, maxRows: 8 }} />
          </Form.Item>
          <Button htmlType="submit">Send appeal</Button>
        </Form>
      )}
    </>
  );
};
`;

const use_page = () => `/**
 * Loads one page of a list and gives antd's List the pagination to turn it.
 *
 * @module components/auth/account/usePage
 * @example
 * \`\`\`tsx
 * const { rows, reload, pagination } = usePage(listNotices);
 * <List dataSource={rows} pagination={pagination} />;
 * \`\`\`
 */
import { useCallback, useEffect, useState } from "react";
import { PAGE_SIZE, type Page } from "../../../requests/AdminLog";
import { attemptAccount } from "./accountErrors";

/** list must keep its identity between renders (useCallback), as a new one is loaded again. */
export const usePage = <T>(list: (page: number) => Promise<Page<T>>) => {
  const [current, setCurrent] = useState(1),
    [loaded, setPage] = useState<Page<T>>({ data: [], total: 0 }),
    { data, total } = loaded,
    reload = useCallback(
      () => attemptAccount(list(current)).then(setPage, () => setPage({ data: [], total: 0 })),
      [list, current],
    );

  useEffect(() => {
    reload();
  }, [reload]);

  return {
    rows: data,
    reload,
    pagination: {
      current,
      total,
      pageSize: PAGE_SIZE,
      onChange: setCurrent,
      hideOnSinglePage: true,
      showSizeChanger: false,
      size: "small" as const,
    },
  };
};
`;

const change_list = () => `/**
 * A paged list of admin changes: each row shows what happened, and the actions it offers.
 *
 * @module components/auth/account/ChangeList
 * @example
 * \`\`\`tsx
 * import { ChangeList } from "./ChangeList";
 * <ChangeList page={usePage(listNotices)} empty="Nothing was changed for you" testId="notice">
 *   {(notice) => notice.change}
 * </ChangeList>;
 * \`\`\`
 */
import React from "react";
import { List } from "antd";
import type { usePage } from "./usePage";

type Row = { id: string };

type Props<T extends Row> = {
  page: Pick<ReturnType<typeof usePage<T>>, "rows" | "pagination">;
  empty: string;
  testId: string;
  header?: string;
  actions?: (row: T) => React.ReactNode[];
  children: (row: T) => React.ReactNode;
};

export const ChangeList = <T extends Row>({
  page,
  empty,
  testId,
  header,
  actions,
  children,
}: Props<T>) => (
  <List
    className="admin-changes"
    header={header}
    locale={{ emptyText: empty }}
    dataSource={page.rows}
    rowKey="id"
    pagination={page.pagination}
    renderItem={(row) => (
      <List.Item actions={actions?.(row)} data-testid={testId}>
        <div className="admin-change">{children(row)}</div>
      </List.Item>
    )}
  />
);
`;

const notices_panel = () => `/**
 * Profile panel: what admins changed for the signed-in user and why. A disabled account or a
 * removal can be appealed while it lasts, and the notice of a removal can be dismissed.
 *
 * @module components/auth/account/NoticesPanel
 * @example
 * \`\`\`tsx
 * import { NoticesPanel } from "@components/auth/account/NoticesPanel";
 * <NoticesPanel {...panelProps} />;
 * \`\`\`
 */
import React from "react";
import { Button, Typography } from "antd";
import { appealNotice, dismissNotice, listNotices, type Notice } from "../../../requests/AdminLog";
import { attemptAccount } from "./accountErrors";
import { AppealForm } from "./AppealForm";
import { ChangeList } from "./ChangeList";
import { PanelHeader, when, type PanelProps } from "./panel";
import { usePage } from "./usePage";

export const NoticesPanel: React.FC<PanelProps> = () => {
  const notices = usePage(listNotices),
    run = (request: Promise<unknown>) => attemptAccount(request).then(notices.reload),
    dismiss = (id: string) => run(dismissNotice(id)).catch(() => null),
    dismissal = ({ id, dismissable }: Notice) =>
      dismissable
        ? [
            <Button key="dismiss" size="small" onClick={() => dismiss(id)}>
              Dismiss
            </Button>,
          ]
        : [];

  return (
    <>
      <PanelHeader title="Notices">Changes admins made to your login and accounts.</PanelHeader>
      <ChangeList
        page={notices}
        empty="Nothing was changed for you"
        testId="notice"
        actions={dismissal}
      >
        {(notice) => (
          <>
            <Typography.Text strong>{notice.change}</Typography.Text>
            <Typography.Text type="secondary">
              {notice.made_by}, {when(notice.inserted_at)}
            </Typography.Text>
            {notice.reason && <Typography.Text>Reason: {notice.reason}</Typography.Text>}
            <AppealForm
              appeal={notice.appeal}
              appealable={notice.appealable}
              onAppeal={(message) => run(appealNotice(notice.id, message))}
            />
          </>
        )}
      </ChangeList>
    </>
  );
};
`;

const account_log_panel = () => `/**
 * Profile panel for account admins: the appeals of people removed from the current account, each
 * to reinstate or decline with a reason, and the log of every change made in it. The log can only
 * be read.
 *
 * @module components/auth/account/AccountLogPanel
 * @example
 * \`\`\`tsx
 * import { AccountLogPanel } from "@components/auth/account/AccountLogPanel";
 * <AccountLogPanel {...panelProps} />;
 * \`\`\`
 */
import React, { useCallback } from "react";
import { Button, Typography } from "antd";
import { useSelector } from "react-redux";
import {
  decideAppeal,
  listAccountAppeals,
  listAccountLog,
  type AccountAppeal,
  type Decision,
} from "../../../requests/AdminLog";
import { selectCurrentAccount } from "../../../state/User";
import { attemptAccount } from "./accountErrors";
import { ChangeList } from "./ChangeList";
import { PanelHeader, when, type PanelProps } from "./panel";
import { usePage } from "./usePage";
import { useReason } from "./useReason";

const decisions: { decision: Decision; label: string; title: string }[] = [
  { decision: "reinstate", label: "Reinstate", title: "Add this person back?" },
  { decision: "decline", label: "Decline", title: "Decline this appeal?" },
];

export const AccountLogPanel: React.FC<PanelProps> = () => {
  const account = useSelector(selectCurrentAccount),
    id = account?.id as string,
    appeals = usePage(useCallback((page: number) => listAccountAppeals(id, page), [id])),
    log = usePage(useCallback((page: number) => listAccountLog(id, page), [id])),
    { ask, dialog } = useReason(),
    decide = (appeal: AccountAppeal, decision: Decision) => (reason: string) =>
      attemptAccount(decideAppeal(appeal.id, decision, reason))
        .catch(() => null)
        .then(() => Promise.all([appeals.reload(), log.reload()])),
    choices = (appeal: AccountAppeal) =>
      appeal.status === "open"
        ? decisions.map(({ decision, label, title }) => (
            <Button
              key={decision}
              size="small"
              onClick={() => ask({ title, note: appeal.email || "" }, decide(appeal, decision))}
            >
              {label}
            </Button>
          ))
        : [<Typography.Text key="status">{appeal.status}</Typography.Text>];

  return (
    <>
      <PanelHeader title="Log and appeals">
        Changes admins made in {account?.name}, and appeals of people who were removed.
      </PanelHeader>
      <ChangeList
        page={appeals}
        header="Appeals"
        empty="No appeals"
        testId="account-appeal"
        actions={choices}
      >
        {(appeal) => (
          <>
            <Typography.Text strong>{appeal.email}</Typography.Text>
            <Typography.Text>{appeal.message}</Typography.Text>
            <Typography.Text type="secondary">
              {appeal.change} Reason: {appeal.reason}
            </Typography.Text>
          </>
        )}
      </ChangeList>
      <ChangeList page={log} header="Log" empty="No changes yet" testId="log-entry">
        {(entry) => (
          <>
            <Typography.Text strong>{entry.change}</Typography.Text>
            <Typography.Text type="secondary">
              {entry.actor_email}, {when(entry.inserted_at)}
            </Typography.Text>
            {entry.reason && <Typography.Text>Reason: {entry.reason}</Typography.Text>}
          </>
        )}
      </ChangeList>
      {dialog}
    </>
  );
};
`;

const notices_panel_test = () => `import React, { useEffect } from "react";
import { useDispatch } from "react-redux";
import { screen, waitFor, within } from "@testing-library/react";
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

const at = "2026-01-02T03:04:05Z",
  appeal = (overrides = {}) => ({
    id: "a1",
    message: "Please look again",
    status: "open",
    decision_reason: null,
    decided_at: null,
    inserted_at: at,
    ...overrides,
  }),
  removal = (overrides = {}) => ({
    id: "n1",
    change: "You were removed from Acme.",
    made_by: "An admin of Acme",
    reason: "Left the team",
    appealable: true,
    dismissable: true,
    appeal: null,
    inserted_at: at,
    ...overrides,
  }),
  SignedIn = ({ admin, children }: React.PropsWithChildren<{ admin: boolean }>) => {
    const dispatch = useDispatch();
    useEffect(() => {
      const account = { id: "Acme", name: "Acme", parent_account_id: null, depth: 0, admin };
      dispatch(
        setUserdata({ id: "u1", accounts: [account], current_account_id: account.id } as any),
      );
    }, [dispatch, admin]);
    return children;
  },
  open = async (section: RegExp, routes: object, admin = true) => {
    const server = fakeAuthServer({ "GET /users/security": () => security(), ...routes });
    renderWithStore(
      <SignedIn admin={admin}>
        <AccountModal visible onCancel={() => null} />
      </SignedIn>,
    );
    await userEvent.click(await screen.findByRole("menuitem", { name: section }));
    return server;
  },
  click = async (name: string) => userEvent.click(await screen.findByRole("button", { name }));

beforeEach(() => {
  localStorage.clear();
  stubBrowser();
});

test("someone removed reads why and appeals", async () => {
  const notices = { current: [removal()] },
    server = await open(/Notices/, {
      "GET /users/notices": () => ({ data: notices.current, total: 1 }),
      "POST /users/notices/n1/appeal": ({ message }: { message: string }) => {
        notices.current = [removal({ appeal: appeal({ message }) })];
        return [201, { data: appeal({ message }) }];
      },
    }),
    notice = within(await screen.findByTestId("notice"));
  expect(notice.getByText("You were removed from Acme.")).toBeInTheDocument();
  expect(notice.getByText("Reason: Left the team")).toBeInTheDocument();
  await userEvent.type(notice.getByLabelText("Appeal"), "I still work here");
  await click("Send appeal");
  expect(await screen.findByText("Your appeal is waiting for an admin")).toBeInTheDocument();
  expect(screen.queryByLabelText("Appeal")).toBeNull();
  expect(server.called("POST /users/notices/n1/appeal")[0].body).toEqual({
    message: "I still work here",
  });
});

test("a declined appeal shows why and can be made again; a removal can be dismissed", async () => {
  const declined = appeal({ status: "declined", decision_reason: "Not this year" }),
    notices = { current: [removal({ appeal: declined })] },
    server = await open(/Notices/, {
      "GET /users/notices": () => ({ data: notices.current, total: notices.current.length }),
      "PUT /users/notices/n1/dismiss": () => {
        notices.current = [];
        return { status: "dismissed" };
      },
    });
  expect(await screen.findByText("Not this year")).toBeInTheDocument();
  expect(screen.getByLabelText("Appeal")).toBeInTheDocument();
  await click("Dismiss");
  expect(await screen.findByText("Nothing was changed for you")).toBeInTheDocument();
  expect(server.called("PUT /users/notices/n1/dismiss")).toHaveLength(1);
});

test("a change that cannot be appealed or dismissed only says what and why", async () => {
  await open(/Notices/, {
    "GET /users/notices": () => ({
      data: [removal({ appealable: false, dismissable: false })],
      total: 1,
    }),
  });
  await screen.findByTestId("notice");
  expect(screen.queryByLabelText("Appeal")).toBeNull();
  expect(screen.queryByRole("button", { name: "Dismiss" })).toBeNull();
});

test("an account admin reads the log and reinstates with a reason", async () => {
  const open_ = {
      ...appeal(),
      user_id: "u2",
      email: "ada@example.com",
      change: "ada@example.com was removed from Acme.",
      reason: "Left the team",
    },
    appeals = { current: [open_] },
    server = await open(/Log and appeals/, {
      "GET /accounts/Acme/appeals": () => ({ data: appeals.current, total: 1 }),
      "GET /accounts/Acme/admin_logs": () => ({
        data: [
          {
            id: "l1",
            action: "member_removed",
            change: "ada@example.com was removed from Acme.",
            actor_email: "boss@example.com",
            actor_role: "owner",
            target_email: "ada@example.com",
            reason: "Left the team",
            inserted_at: at,
          },
        ],
        total: 1,
      }),
      "PUT /account_appeals/a1": () => {
        appeals.current = [{ ...open_, status: "reinstated" }];
        return { data: appeals.current[0] };
      },
    }),
    entry = within(await screen.findByTestId("log-entry"));
  expect(entry.getByText(/boss@example.com/)).toBeInTheDocument();
  expect(entry.queryByRole("button")).toBeNull();
  await click("Reinstate");
  expect(await screen.findByRole("button", { name: "Confirm" })).toBeDisabled();
  await giveReason("A mistake");
  expect(await screen.findByText("reinstated")).toBeInTheDocument();
  expect(server.called("PUT /account_appeals/a1")[0].body).toEqual({
    decision: "reinstate",
    reason: "A mistake",
  });
  await waitFor(() => expect(server.called("GET /accounts/Acme/admin_logs")).toHaveLength(2));
});

test("a member who is not an admin has no log", async () => {
  await open(/Notices/, { "GET /users/notices": () => ({ data: [], total: 0 }) }, false);
  expect(screen.queryByRole("menuitem", { name: /Log and appeals/ })).toBeNull();
});
`;

const locked_notice = () => `/**
 * Sign-in modal view for someone whose login is locked: why, and a form to appeal it.
 *
 * @module components/auth/login/LockedNotice
 * @example
 * \`\`\`tsx
 * import { LockedNotice, lockedIn } from "./login/LockedNotice";
 * const locked = lockedIn(error);
 * locked && <LockedNotice locked={locked} onBack={back} />;
 * \`\`\`
 */
import React, { useState } from "react";
import { Alert, Button } from "antd";
import { appealLock, type Locked } from "../../../requests/AdminLog";
import { attemptAccount } from "../account/accountErrors";
import { AppealForm } from "../account/AppealForm";
import { when } from "../account/panel";

/** What a refused sign-in says about the lock, or null when it failed for something else. */
export const lockedIn = (error: { data?: { locked?: Locked } }): Locked | null =>
  error.data?.locked ?? null;

const PREFIX = "#locked=";

/** The lock a provider's sign-in page came back with, in the address: base64url of UTF-8 JSON. */
export const lockedInAddress = (hash: string): Locked | null => {
  if (!hash.startsWith(PREFIX)) return null;
  try {
    const packed = hash.slice(PREFIX.length).replace(/-/g, "+").replace(/_/g, "/"),
      bytes = Uint8Array.from(atob(packed), (char) => char.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)).locked ?? null;
  } catch {
    return null;
  }
};

export const LockedNotice: React.FC<{ locked: Locked; onBack: () => void }> = ({
  locked,
  onBack,
}) => {
  const [appeal, setAppeal] = useState(locked.appeal),
    send = (message: string) => attemptAccount(appealLock(locked.token, message)).then(setAppeal);

  return (
    <div data-testid="locked-notice">
      <Alert
        type="error"
        showIcon
        message={\`An admin locked your login on \${when(locked.locked_at)}\`}
        description={locked.reason && \`Reason: \${locked.reason}\`}
      />
      <AppealForm appeal={appeal} onAppeal={send} />
      <Button type="link" block onClick={onBack}>
        Back to sign in
      </Button>
    </div>
  );
};
`;

const admin_log_requests = () => `/**
 * Requests for what admins changed about others: the notices the signed-in user got, their appeals,
 * and, for account admins, the account's log and the appeals of people removed from it.
 *
 * @module requests/AdminLog
 * @example
 * \`\`\`ts
 * import { appealNotice, listNotices } from "@requests/AdminLog";
 * const { data } = await listNotices();
 * await appealNotice(data[0].id, "Please look again");
 * \`\`\`
 */
import { api } from "./Passkeys";

type Page<T> = { data: T[]; total: number };

type AppealStatus = "open" | "reinstated" | "declined" | "closed";

type Appeal = {
  id: string;
  message: string;
  status: AppealStatus;
  decision_reason: string | null;
  decided_at: string | null;
  inserted_at: string;
};

/** made_by names a role, never which admin. appealable: it still stands, so it can be appealed */
type Notice = {
  id: string;
  change: string;
  made_by: string;
  reason: string | null;
  appealable: boolean;
  dismissable: boolean;
  appeal: Appeal | null;
  inserted_at: string;
};

/** Why a sign-in was refused. The token appeals the lock and does nothing else */
type Locked = {
  reason: string | null;
  locked_at: string;
  appeal: Appeal | null;
  token: string;
};

type AccountAppeal = Appeal & {
  user_id: string;
  email: string | null;
  change: string;
  reason: string | null;
};

type LogEntry = {
  id: string;
  action: string;
  change: string;
  actor_email: string;
  actor_role: string;
  target_email: string | null;
  reason: string | null;
  inserted_at: string;
};

type Decision = "reinstate" | "decline";

/** The pages the server answers, counted from 0 there and from 1 in the UI */
const PAGE_SIZE = ${PAGE_SIZE};

const page = <T,>(route: string, number: number): Promise<Page<T>> =>
  api(\`\${route}?page=\${number - 1}\`);

const listNotices = (number = 1) => page<Notice>("users/notices", number);
const appealNotice = (id: string, message: string): Promise<Appeal> =>
  api(\`users/notices/\${id}/appeal\`, "POST", { message }).then((res) => res.data);
const dismissNotice = (id: string) => api(\`users/notices/\${id}/dismiss\`, "PUT", {});
const appealLock = (token: string, message: string): Promise<Appeal> =>
  api("users/locked/appeal", "POST", { token, message }).then((res) => res.data);

const listAccountLog = (id: string, number = 1) =>
  page<LogEntry>(\`accounts/\${id}/admin_logs\`, number);
const listAccountAppeals = (id: string, number = 1) =>
  page<AccountAppeal>(\`accounts/\${id}/appeals\`, number);
const decideAppeal = (id: string, decision: Decision, reason: string): Promise<AccountAppeal> =>
  api(\`account_appeals/\${id}\`, "PUT", { decision, reason }).then((res) => res.data);

export {
  PAGE_SIZE,
  listNotices,
  appealNotice,
  dismissNotice,
  appealLock,
  listAccountLog,
  listAccountAppeals,
  decideAppeal,
};
export type { AccountAppeal, Appeal, Decision, Locked, LogEntry, Notice, Page };
`;

/** Writes the reason dialog, the Notices and Log panels, the appeal form and the locked view */
const add_auth_appeals_ui = (appData: ApiAppData) => {
  const { LibDir, AuthAccountUiDir } = appData;

  return generateFiles(
    [
      [AuthAccountUiDir, "useReason.tsx", use_reason()],
      [AuthAccountUiDir, "ReasonField.tsx", reason_field()],
      [AuthAccountUiDir, "AppealForm.tsx", appeal_form()],
      [AuthAccountUiDir, "usePage.ts", use_page()],
      [AuthAccountUiDir, "ChangeList.tsx", change_list()],
      [AuthAccountUiDir, "NoticesPanel.tsx", notices_panel()],
      [AuthAccountUiDir, "AccountLogPanel.tsx", account_log_panel()],
      [AuthAccountUiDir, "NoticesPanel.test.tsx", notices_panel_test()],
      [join(LibDir, "lib/typescript/components/auth/login"), "LockedNotice.tsx", locked_notice()],
      [join(LibDir, "lib/typescript/requests"), "AdminLog.tsx", admin_log_requests()],
    ],
    "add_auth_appeals_ui",
  );
};

export { add_auth_appeals_ui };
