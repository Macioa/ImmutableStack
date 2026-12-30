/**
 * Writes the tests of the admin log, its notices and emails, and appeals.
 *
 * @module generators/add_auth/add_auth_admin_log_tests
 * @example
 * ```ts
 * import { add_auth_admin_log_tests } from "@/generators/add_auth/add_auth_admin_log_tests";
 * await add_auth_admin_log_tests(apiAppData);
 * ```
 */
import { generateFiles } from "..";
import { ApiAppData } from "../add_api";
import type { Database } from "@/utils/database";

/** What each database raises when a trigger refuses */
const databaseError = (Database?: Database) =>
  Database === "sqlite" ? "Exqlite.Error" : "Postgrex.Error";

/** SQL that clears the log without its DELETE trigger */
const emptying = (Database?: Database) =>
  Database === "sqlite"
    ? "INSERT OR REPLACE INTO admin_logs SELECT * FROM admin_logs"
    : "TRUNCATE admin_logs CASCADE";

const admin_log_test = ({
  Database,
  AppNameSnake,
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.AdminLogTest do
  @moduledoc "Every change to someone else needs a reason, is logged for good, and is emailed to them."
  use ${ApiNameCamel}.ConnCase, async: false

  import ${ApiNameCamel}.AuthTestHelpers
  import Ecto.Query
  import Phoenix.LiveViewTest
  import Swoosh.TestAssertions

  alias ${ApiNameCamel}.{Accounts, Admin, IthibatiHelpers}

  alias ${ApiNameCamel}.Accounts.{
    AccountAccess,
    AccountGroups,
    AccountInvitations,
    AccountMember,
    AdminLog,
    AdminLogEntry,
    AdminNotice,
    ChangeText,
    NoticeMailer,
    Notices,
    OAuthAccounts,
    Offers,
    User
  }

  alias ${ApiNameCamel}.Admin.{AccountTree, DashboardPage, Locks, Roles}
  alias Ithibati.Identity.Passkeys

  alias ${AppNameCamel}.AuthRepo, as: Repo

  alias Ecto.Adapters.SQL.Sandbox

  @own ~w(
    POST:/api/users/log_in POST:/api/users/register POST:/api/users/log_in/two_factor
    POST:/api/users/log_in/two_factor/email POST:/api/users/log_in/two_factor/totp
    POST:/api/users/reset_password PUT:/api/users/reset_password/:token
    POST:/api/users/confirm/:token POST:/api/oauth/signup/code POST:/api/oauth/signup
    POST:/api/oauth/token DELETE:/api/users/log_out POST:/api/users/token
    PUT:/api/users/settings DELETE:/api/users/sessions POST:/api/users/recovery_codes
    PUT:/api/users/passkeys/:id DELETE:/api/users/passkeys/:id PUT:/api/users/password
    PUT:/api/users/security POST:/api/users/security/totp PUT:/api/users/security/totp
    DELETE:/api/users/security/totp POST:/api/users/security/email PUT:/api/users/security/email
    DELETE:/api/users/security/email POST:/api/users/email PUT:/api/users/email
    POST:/api/users/oauth/link DELETE:/api/users/oauth/:id POST:/api/accounts
    POST:/api/users/locked/appeal POST:/api/users/notices/:id/appeal
    PUT:/api/users/notices/:id/dismiss
  )

  @logged ~w(
    PUT:/api/accounts/:id DELETE:/api/accounts/:id PUT:/api/accounts/:id/parent
    PUT:/api/accounts/:id/owner POST:/api/accounts/:id/members
    DELETE:/api/accounts/:id/members/:user_id PUT:/api/accounts/:id/require_2fa
    PUT:/api/accounts/:id/security POST:/api/accounts/join POST:/api/accounts/:id/invitations
    DELETE:/api/accounts/:id/invitations/:invitation_id POST:/api/accounts/:id/access
    PATCH:/api/account_access/:id DELETE:/api/account_access/:id
    PUT:/api/account_access/:id/users/:user_id DELETE:/api/account_access/:id/users/:user_id
    POST:/api/accounts/:id/access_groups PUT:/api/account_access_groups/:id
    DELETE:/api/account_access_groups/:id POST:/api/invitations DELETE:/api/invitations/:id
    PUT:/api/account_appeals/:id
  )

  setup do
    :ok = Sandbox.checkout(Repo)
    Sandbox.mode(Repo, {:shared, self()})
    IthibatiHelpers.claim_instance!()
    [admin, owner] = [app_admin(), user("owner")]
    account = account(owner, "Acme")
    {:ok, admin: admin, owner: owner, account: account, member: member(account)}
  end

  defp logs(action),
    do: Repo.all(from(l in AdminLogEntry, where: l.action == ^to_string(action)))

  defp told(log),
    do:
      Repo.all(from(n in AdminNotice, where: n.log_id == ^log.id, select: n.user_id))
      |> Enum.sort()

  defp ids(users), do: users |> Enum.map(& &1.id) |> Enum.sort()

  defp emailed_with(reason, email) do
    NoticeMailer.sweep()
    assert Enum.any?(sent(), &(&1.to == [{"", email}] and says?(&1, reason)))
  end

  defp says?(%{text_body: text, html_body: html}, reason),
    do: text =~ reason and html =~ reason

  defp sent do
    receive do
      {:email, email} -> [email | sent()]
    after
      0 -> []
    end
  end

  defp forget_what_was_sent do
    NoticeMailer.sweep()
    sent()
  end

  describe "no changing route or event is missing" do
    test "each API route that changes something is logged, or changes only your own" do
      changing =
        for %{path: "/api" <> _ = path, verb: verb} <- ${ApiNameCamel}.Router.__routes__(),
            verb != :get,
            do: "#{verb |> to_string() |> String.upcase()}:#{path}"

      assert Enum.sort(changing) == Enum.sort(@own ++ @logged)
    end

    test "each button of the Admin page that changes something asks for a reason", context do
      %{conn: conn, admin: admin, account: account, member: member} = context
      {:ok, _} = AccountInvitations.invite(account, %{"email" => "a@example.com"}, by(admin))
      {:ok, view, _html} = conn |> browser(admin) |> live("/dev/dashboard/admin?nav=users")
      users = render_hook(view, "select_user", %{"id" => member.id})
      {:ok, view, _html} = conn |> browser(admin) |> live("/dev/dashboard/admin?nav=accounts")
      accounts = render_hook(view, "select_account", %{"id" => account.id})
      {:ok, _view, invitations} =
        conn |> browser(admin) |> live("/dev/dashboard/admin?nav=invitations")

      events = ~r/phx-click="([^"]+)"/ |> Regex.scan(users <> accounts <> invitations)
      clicked = events |> Enum.map(&List.last/1) |> Enum.uniq()
      assert "ask" in clicked
      assert [] == Enum.filter(DashboardPage.changes(), &(&1 in clicked))
    end

    test "an event sent without its form still needs a reason", context do
      %{conn: conn, admin: admin, member: member} = context
      {:ok, view, _html} = conn |> browser(admin) |> live("/dev/dashboard/admin")
      html = render_hook(view, "lock_user", %{"id" => member.id})
      assert html =~ "give a reason"
      refute Repo.get(User, member.id).locked_at
    end
  end

  describe "a change to a user's login" do
    setup %{member: member} do
      profile = %{"id" => 7, "email" => member.email}
      {:ok, token} = OAuthAccounts.link(member, "github", profile, %{"access_token" => "t"})

      {:ok, key} =
        Passkeys.add_key(member, %{key_id: "k", public_key: "p", label: "Laptop"})

      Accounts.generate_user_session_token(member)
      Accounts.generate_user_session_token(member)
      [%{family_id: family} | _] = Admin.user_details(member.id).sessions
      {:ok, token: token, key: key, family: family}
    end

    test "needs a reason, is logged and emailed", context do
      %{admin: admin, member: %{id: id} = member} = context

      [
        session_revoked: &Admin.revoke_session(id, context.family, &1),
        sessions_revoked: &Admin.revoke_sessions(id, &1),
        passkey_removed: &Admin.remove_passkey(id, context.key.id, &1),
        provider_unlinked: &Admin.unlink_provider(id, context.token.id, &1),
        recovery_codes_reset: &Admin.reset_recovery_codes(id, &1),
        two_factor_reset: &Admin.reset_two_factor(id, &1),
        app_tag_given: &Roles.set_app_tag(id, "invitations", true, &1),
        app_tag_taken: &Roles.set_app_tag(id, "invitations", false, &1),
        user_locked: &Locks.lock_user(id, &1),
        user_unlocked: &Locks.unlock_user(id, &1)
      ]
      |> Enum.each(fn {action, change} ->
        forget_what_was_sent()
        assert {action, {:error, :reason_required}} == {action, change.(by: admin)}
        assert {:error, :reason_required} = change.(by: admin, reason: "  ")

        assert {:error, :reason_too_long} =
                 change.(by: admin, reason: String.duplicate("x", 501))

        assert {action, []} == {action, logs(action)}

        reason = "Because of #{action}"
        assert {:ok, _result} = change.(by: admin, reason: " #{reason} ")
        assert [log] = logs(action)

        assert {log.reason, log.actor_id, log.actor_role, log.target_id} ==
                 {reason, admin.id, :app_admin, id}

        assert told(log) == [id]
        emailed_with(reason, member.email)
      end)
    end

    test "that changes nothing is not logged", %{admin: admin, member: member} do
      {:ok, _} = Locks.unlock_user(member.id, by(admin))

      assert logs(:user_unlocked) == []
    end

    test "on yourself is logged, and needs no reason", %{admin: admin} do
      Accounts.generate_user_session_token(admin)
      assert {:ok, _} = Admin.revoke_sessions(admin.id, by: admin)
      assert [log] = logs(:sessions_revoked)
      assert told(log) == []
    end
  end

  describe "a change to an account" do
    test "tells everyone it affects, but not the person making it", context do
      %{admin: admin, owner: owner, account: account, member: member} = context
      top = account(owner, "Top")
      above = member(top)
      sub = account(owner, "Sub", account)
      below = member(sub)
      everyone = ids([owner, member, below])

      [
        {:account_renamed, &Accounts.rename_account(account, "New", &1), ids([owner, member])},
        {:account_policy_changed,
         &Admin.set_account_policy(account.id, :allow_email_codes, false, &1), everyone},
        {:account_disabled, &Locks.set_account_disabled(account.id, true, &1), everyone},
        {:account_enabled, &Locks.set_account_disabled(account.id, false, &1), everyone},
        {:account_moved, &AccountTree.move(account.id, top.id, &1),
         ids([owner, member, below, above])},
        {:account_admin_given, &Roles.set_account_admin(account.id, member.id, true, &1),
         [member.id]},
        {:account_admin_taken, &Roles.set_account_admin(account.id, member.id, false, &1),
         [member.id]},
        {:account_transferred, &Roles.transfer(account.id, member.id, &1), ids([owner, member])},
        {:account_deleted, &Accounts.delete_account(sub, &1),
         ids([owner, member, below, above])}
      ]
      |> Enum.each(fn {action, change, people} ->
        forget_what_was_sent()
        assert {action, {:error, :reason_required}} == {action, change.(by: admin)}
        assert {action, []} == {action, logs(action)}
        reason = "Because of #{action}"
        assert {:ok, _result} = change.(by: admin, reason: reason)
        assert [log] = logs(action)
        assert {action, told(log)} == {action, people}
        emailed_with(reason, Accounts.find_user(hd(people)).email)
      end)

      {:ok, _} = Accounts.rename_account(account, "Again", by(owner))
      [log] = :account_renamed |> logs() |> Enum.filter(&(&1.actor_id == owner.id))
      refute owner.id in told(log)
    end

    test "made alone needs no reason", %{owner: owner} do
      alone = account(owner, "Alone")
      assert {:ok, _} = Accounts.rename_account(alone, "Mine", by: owner)
      assert [%{reason: nil, actor_role: :owner}] = logs(:account_renamed)
    end

    test "that changes nothing is not logged", %{owner: owner, account: account} do
      assert {:ok, _} = Accounts.rename_account(account, "Acme", by(owner))
      assert {:ok, _} = Accounts.transfer_account_ownership(account, owner, by(owner))
      assert logs(:account_renamed) ++ logs(:account_transferred) == []
    end
  end

  describe "a group admin's change" do
    test "to who belongs and what they hold is logged and told", context do
      %{owner: owner, account: account, member: member} = context
      tag("reports", :account)
      tag("billing", :account)
      other = user()

      {:ok, group} = AccountGroups.create(account, "Money", ["billing"], by: owner)
      {:ok, [offer]} = Offers.add(account, %{"group_ids" => [group.name]}, by: owner)

      [
        {:member_added, &Accounts.add_account_member(account, other, &1), other},
        {:access_given, &Offers.give(offer, member, &1), member},
        {:access_changed, &Offers.update(offer, %{"members" => true}, &1), member},
        {:group_changed, &AccountGroups.update(group, "Money", ["reports"], &1), member},
        {:access_taken, &Offers.take(offer, member, &1), member},
        {:member_removed, &Accounts.remove_account_member(account, other, &1), other}
      ]
      |> Enum.each(fn {action, change, person} ->
        forget_what_was_sent()
        assert {action, {:error, :reason_required}} == {action, change.(by: owner)}
        reason = "Because of #{action}"
        assert {:ok, _result} = change.(by: owner, reason: reason)
        [%{actor_role: :owner} = log] = Enum.filter(logs(action), &(&1.actor_id == owner.id))
        assert {action, told(log)} == {action, [person.id]}
        emailed_with(reason, person.email)
      end)

      for {action, change} <- [
            access_withdrawn: &Offers.remove(offer, &1),
            group_deleted: &AccountGroups.delete(group, &1)
          ] do
        {:ok, _} = Offers.give(Repo.get(AccountAccess, offer.id) || remade(account, group), member, by(owner))
        assert {action, {:error, :reason_required}} == {action, change.(by: owner)}
        assert {:ok, _} = change.(by(owner))
        assert [log] = logs(action)
        assert told(log) == [member.id]
      end
    end

    defp remade(account, group) do
      {:ok, [offer]} = Offers.add(account, %{"group_ids" => [group.name]}, by())
      offer
    end

    test "removing someone inherited changes nothing they hold", context do
      %{owner: owner, account: account, member: member} = context
      tag("reports", :account)
      sub = account(owner, "Sub", account)
      sub |> offer(tag: "reports") |> hold(member)

      assert {:error, :inherited} = Accounts.remove_account_member(sub, member, by(owner))
      assert Repo.aggregate(Offers.held_from(sub.id, member.id), :count) == 1
      assert logs(:member_removed) == []
    end

    test "names the admin's role as it was", %{account: account, member: member} do
      admin = admin(account)
      {:ok, _} = Accounts.remove_account_member(account, member, by(admin))
      assert [%{actor_role: :account_admin} = log] = logs(:member_removed)
      assert ChangeText.made_by(log) == "An admin of Acme"
    end
  end

  describe "an invitation" do
    test "into an account needs a reason, which says why once they joined", context do
      %{owner: owner, account: account} = context
      guest = user("guest")
      attrs = %{"email" => guest.email}
      assert {:error, :reason_required} = AccountInvitations.invite(account, attrs, by: owner)

      {:ok, %{token: token}} =
        AccountInvitations.invite(account, attrs, by: owner, reason: "New hire")

      {:ok, _member} = AccountInvitations.join(guest, token)
      assert [%{actor_role: :inviter, reason: "New hire"} = log] = logs(:member_added) |> Enum.filter(&(&1.target_id == guest.id))
      assert told(log) == [guest.id]
      assert [%{target_email: email, reason: "New hire"}] = logs(:invitation_sent)
      assert email == guest.email
    end

    test "from before reasons joins with who invited", %{owner: owner, account: account} do
      guest = user("guest")

      {:ok, invitation} =
        AccountInvitations.invite(account, %{"email" => guest.email}, by(owner))

      invitation |> Ecto.Changeset.change(note: nil) |> Repo.update!()
      {:ok, _} = AccountInvitations.join(guest, invitation.token)
      reason = "Invited by #{owner.email}"
      assert Enum.any?(logs(:member_added), &(&1.reason == reason))
    end

    test "is logged when withdrawn, without a reason", %{owner: owner, account: account} do
      {:ok, %{id: id}} = AccountInvitations.invite(account, %{}, by(owner))
      assert {:ok, _} = AccountInvitations.withdraw(account.id, id, by: owner)
      assert [%{account_name: "Acme"}] = logs(:invitation_withdrawn)
    end

    test "to register is logged with its sender", %{admin: admin} do
      {:ok, _} = AccountInvitations.invite_to_register(%{"email" => "x@example.com"}, by: admin)
      assert [%{actor_role: :inviter, reason: nil, account_id: nil}] = logs(:invitation_sent)
    end
  end

  describe "the log" do
    setup %{admin: admin, member: member} do
      {:ok, _} = Locks.lock_user(member.id, by(admin))
      [log] = logs(:user_locked)
      {:ok, log: log}
    end

    defp joined(hours) do
      at = DateTime.utc_now(:second) |> DateTime.add(hours, :hour)
      Repo.update_all(AccountMember, set: [inserted_at: at])
    end

    for sql <- [
          "UPDATE admin_logs SET reason = 'other'",
          "DELETE FROM admin_logs",
          "${emptying(Database)}"
        ] do
      test "refuses #{sql}", %{log: log} do
        assert_raise ${databaseError(Database)}, ~r/cannot be changed or deleted/, fn ->
          Repo.query!(unquote(sql))
        end

        assert Repo.get(AdminLogEntry, log.id).reason == log.reason
      end
    end

    test "outlives the account and shows to its admins with their people's logins", context do
      %{owner: owner, account: account, admin: admin, member: member} = context
      joined(-1)
      {:ok, _} = Accounts.rename_account(account, "New", by(admin))
      path = "/api/accounts/#{account.id}/admin_logs"
      body = owner |> api() |> get(path) |> json_response(200)
      assert body["total"] == 3
      changes = Enum.map(body["data"], & &1["action"])
      assert Enum.sort(changes) == ["account_renamed", "member_added", "user_locked"]
      refute Enum.any?(changes, &(&1 == "app_tag_given"))
      {:ok, _} = Locks.unlock_user(member.id, by(admin))
      assert (member |> api() |> get(path)).status == 403
      assert (user() |> api() |> get(path)).status == 403
      assert (build_conn() |> get(path)).status == 401

      {:ok, _} = Accounts.delete_account(account, by(admin))
      assert [%{account_name: "New"}] = logs(:account_deleted)
      assert length(logs(:account_renamed)) == 1
    end

    test "shows an account nothing from before someone joined it", %{member: member} do
      stranger = user("stranger")
      account = account(stranger, "Bait")
      member(account, member)
      joined(1)
      {rows, 1} = AdminLog.account_page(account.id)
      assert [%{action: "member_added"}] = rows
    end

    test "is searched by email on the Admin page", %{conn: conn, admin: admin, member: member} do
      {:ok, view, html} = conn |> browser(admin) |> live("/dev/dashboard/admin?nav=logs")
      assert html =~ "#{member.email}&#39;s login was locked."
      refute view |> element("#admin-log-search") |> render_change(%{q: "nobody"}) =~ "was locked"
    end

    test "has a route only to read it" do
      for %{path: path, verb: verb} <- ${ApiNameCamel}.Router.__routes__(), path =~ "admin_logs",
          do: assert(verb == :get)
    end
  end

  describe "a reason" do
    test "that shows nothing is refused", %{admin: admin, member: member} do
      for reason <- ["\\u200B", "\\u3164", "\\u0000", "\\u2060 \\u00AD"],
          do:
            assert(
              {:error, :reason_required} = Locks.lock_user(member.id, by: admin, reason: reason)
            )
    end

    test "is kept without control characters", %{admin: admin, member: member} do
      {:ok, _} = Locks.lock_user(member.id, by: admin, reason: "Sp\\u0000am \\u{1F44B}")
      assert [%{reason: "Spam \\u{1F44B}"}] = logs(:user_locked)
    end

    test "that is too long never reports an invitation withdrawn", %{admin: admin} do
      {:ok, _grant} = Accounts.grant_access(admin, "invitations")
      {:ok, %{id: id}} = AccountInvitations.invite_to_register(%{}, by: admin)
      body = %{reason: String.duplicate("x", 501)}
      refused = admin |> api() |> delete("/api/invitations/#{id}", body)
      assert error(refused, 422) == "reason_too_long"
      assert Repo.get(${ApiNameCamel}.Accounts.Invitation, id)
    end
  end

  describe "all or nothing" do
    test "a refused change leaves no log", %{owner: owner, account: account} do
      assert {:error, :owner} = Accounts.remove_account_member(account, owner, by())
      assert {:error, :cycle} = Accounts.move_account(account, account.id, by())
      assert logs(:member_removed) ++ logs(:account_moved) == []
    end

    test "a log that fails undoes the change", %{admin: admin, member: member} do
      Repo.query!("ALTER TABLE admin_logs RENAME TO moved_admin_logs")

      assert_raise ${databaseError(Database)}, fn -> Locks.lock_user(member.id, by(admin)) end
      refute Repo.get(User, member.id).locked_at
    end
  end

  describe "the emails" do
    test "that fail are tried again, five times", %{admin: admin, member: member} do
      forget_what_was_sent()
      config = Application.get_env(:${AppNameSnake}, ${AppNameCamel}.Mailer)
      on_exit(fn -> Application.put_env(:${AppNameSnake}, ${AppNameCamel}.Mailer, config) end)
      Application.put_env(:${AppNameSnake}, ${AppNameCamel}.Mailer, adapter: ${ApiNameCamel}.NoAdapter)
      {:ok, _} = Locks.lock_user(member.id, by(admin))

      ExUnit.CaptureLog.capture_log(fn -> assert NoticeMailer.sweep() == 0 end)
      assert Notices.claim() == nil
      lapse()
      Application.put_env(:${AppNameSnake}, ${AppNameCamel}.Mailer, config)
      assert NoticeMailer.sweep() == 1
      assert NoticeMailer.sweep() == 0

      Repo.update_all(AdminNotice, set: [emailed_at: nil, attempts: Notices.max_attempts()])
      lapse()
      assert NoticeMailer.sweep() == 0
    end

    defp lapse do
      long_ago = DateTime.add(DateTime.utc_now(), -1, :hour)
      Repo.update_all(AdminNotice, set: [claimed_at: long_ago])
    end

    test "say an admin did it, never which, and offer an appeal", context do
      %{admin: admin, member: member} = context
      forget_what_was_sent()
      {:ok, _} = Locks.lock_user(member.id, by(admin))
      NoticeMailer.sweep()

      assert_email_sent(fn email ->
        refute email.text_body =~ admin.email
        assert email.text_body =~ "Your login was locked."
        assert email.text_body =~ "An app admin"
        assert email.text_body =~ "appeal"
      end)
    end
  end

  test "pages of the log hold ten", %{admin: admin, account: account} do
    for n <- 1..12, do: {:ok, _} = Accounts.rename_account(account, "N#{n}", by(admin))
    {rows, total} = AdminLog.page(admin.email)
    assert {length(rows), total} == {10, 12}
    assert {rest, 12} = AdminLog.page(admin.email, 1)
    assert length(rest) == 2
  end
end
`;

const appeals_test = ({
  Database,
  AppNameSnake,
  AppNameCamel,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.AppealsTest do
  @moduledoc "Someone locked, disabled or removed sees why, appeals, and is reinstated or declined."
  use ${ApiNameCamel}.ConnCase, async: false

  import ${ApiNameCamel}.AuthTestHelpers
  import Phoenix.LiveViewTest

  alias ${ApiNameCamel}.{Accounts, IthibatiHelpers}

  alias ${ApiNameCamel}.Accounts.{
    AdminAppeal,
    Appeals,
    Notices,
    OAuthAccounts,
    Offers,
    TwoFactor,
    User
  }

  alias ${ApiNameCamel}.Admin.Locks

  alias ${AppNameCamel}.AuthRepo, as: Repo

  alias Ecto.Adapters.SQL.Sandbox

  setup do
    :ok = Sandbox.checkout(Repo)
    Sandbox.mode(Repo, {:shared, self()})
    IthibatiHelpers.claim_instance!()
    [admin, owner] = [app_admin(), user("owner")]
    account = account(owner, "Acme")
    {:ok, admin: admin, owner: owner, account: account, member: member(account)}
  end

  defp notices(user), do: user |> api() |> get("/api/users/notices") |> json_response(200)

  defp notice(user, about),
    do: Enum.find(notices(user)["data"], &(&1["change"] =~ about)) || flunk("no #{about}")

  defp appeal(user, id, message \\\\ "Please look again"),
    do: user |> api() |> post("/api/users/notices/#{id}/appeal", %{message: message})

  defp decide(user, id, decision, reason \\\\ "Looked again"),
    do:
      user
      |> api()
      |> put("/api/account_appeals/#{id}", %{decision: decision, reason: reason})

  defp removed(%{account: account, owner: owner, member: member}) do
    {:ok, _} = Accounts.remove_account_member(account, member, by(owner, reason: "Left the team"))
    notice(member, "removed from Acme")["id"]
  end

  defp locked(%{admin: admin, member: member}) do
    {:ok, _} = Locks.lock_user(member.id, by(admin, reason: "Spam"))
    member.email |> log_in() |> json_response(403) |> Map.fetch!("locked")
  end

  defp appeal_lock(token, message \\\\ "Not me"),
    do: post(build_conn(), "/api/users/locked/appeal", %{token: token, message: message})

  describe "someone removed" do
    test "sees why, appeals, and is added back with what they held", context do
      %{account: account, owner: owner, member: member} = context
      tag("reports", :account)
      tag("billing", :account)
      kept = offer(account, tag: "reports")
      hold(kept, member)
      gone = offer(account, tag: "billing")
      hold(gone, member)
      id = removed(context)
      Repo.delete!(gone)

      assert %{
               "reason" => "Left the team",
               "made_by" => "An admin of Acme",
               "appealable" => true,
               "dismissable" => true,
               "appeal" => nil
             } = notice(member, "removed")

      assert appeal(member, id).status == 201
      assert member |> appeal(id) |> error(409) == "already_appealed"

      path = "/api/accounts/#{account.id}/appeals"
      %{"data" => [row], "total" => 1} = owner |> api() |> get(path) |> json_response(200)
      assert {row["email"], row["reason"]} == {member.email, "Left the team"}
      assert owner |> decide(row["id"], "reinstate", "") |> error(422) == "reason_required"
      refute Accounts.direct_member?(account.id, member)

      body = owner |> decide(row["id"], "reinstate") |> json_response(200)
      assert body["data"]["status"] == "reinstated"
      assert Accounts.direct_member?(account.id, member)
      assert Repo.aggregate(Offers.held_from(account.id, member.id), :count) == 1
      assert %{"reason" => "Looked again"} = notice(member, "You were added to Acme")
      assert %{"appealable" => false} = notice(member, "removed")
      assert owner |> decide(row["id"], "decline") |> error(409) == "already_decided"
    end

    test "can appeal again after a decline, and hide the notice", context do
      %{member: member, owner: owner} = context
      id = removed(context)
      %{"data" => %{"id" => first}} = member |> appeal(id) |> json_response(201)
      assert decide(owner, first, "decline", "No").status == 200

      assert %{"appeal" => %{"status" => "declined", "decision_reason" => "No"}} =
               notice(member, "removed")

      assert notice(member, "declined")["reason"] == "No"
      assert appeal(member, id, "Really").status == 201

      dismiss = fn id -> member |> api() |> put("/api/users/notices/#{id}/dismiss") end
      assert dismiss.(id).status == 200
      refute Enum.any?(notices(member)["data"], &(&1["id"] == id))
      other = notice(member, "declined")["id"]
      assert other |> dismiss.() |> error(409) == "not_dismissable"
    end

    test "is decided only by that account's admins and app admins", context do
      %{member: member, account: account, admin: admin} = context
      id = removed(context)
      %{"data" => %{"id" => appeal}} = member |> appeal(id) |> json_response(201)
      stranger = user()
      account(stranger, "Elsewhere")

      for refused <- [stranger, member, member(account)],
          do: assert(decide(refused, appeal, "reinstate").status == 404)

      assert (stranger |> api() |> get("/api/accounts/#{account.id}/appeals")).status == 403
      assert {:ok, _} = Appeals.decide(appeal, :reinstate, by(admin, as: :app_admin))
      assert Accounts.direct_member?(account.id, member)
    end

    test "never decides their own appeal, even as an app admin", context do
      %{account: account, owner: owner, admin: admin} = context
      member(account, admin)
      {:ok, _} = Accounts.remove_account_member(account, admin, by(owner))
      {:ok, appeal} = Appeals.open(admin, notice(admin, "removed")["id"], "Me")
      assert {:error, :own_appeal} = Appeals.decide(appeal.id, :reinstate, by(admin))
    end

    test "cannot appeal someone else's removal, or say nothing", context do
      id = removed(context)
      assert user() |> appeal(id) |> error(404) == "Not found"
      assert appeal(context.member, id, "  ").status == 422
      assert appeal(context.member, id, "\\u200B").status == 422
      assert appeal(context.member, id, String.duplicate("x", 2001)).status == 422
    end

    test "keeps the appeal open while the plan has no room", context do
      %{member: member, owner: owner} = context
      id = removed(context)
      %{"data" => %{"id" => appeal}} = member |> appeal(id) |> json_response(201)
      Application.put_env(:${AppNameSnake}_${ApiNameSnake}, :member_limit, {__MODULE__, :full})
      on_exit(fn -> Application.put_env(:${AppNameSnake}_${ApiNameSnake}, :member_limit, nil) end)
      assert owner |> decide(appeal, "reinstate") |> error(409) == "member_limit"
      assert Repo.get(AdminAppeal, appeal).status == :open
    end

    test "who is back already has nothing to appeal", context do
      %{member: member, account: account, owner: owner} = context
      id = removed(context)
      %{"data" => %{"id" => appeal}} = member |> appeal(id) |> json_response(201)
      {:ok, _} = Accounts.add_account_member(account, member, by(owner))
      assert Repo.get(AdminAppeal, appeal).status == :reinstated
      assert member |> appeal(id) |> error(409) == "outdated"
    end

    test "has it closed when the account is deleted", context do
      %{member: member, account: account, owner: owner} = context
      id = removed(context)
      %{"data" => %{"id" => appeal}} = member |> appeal(id) |> json_response(201)
      {:ok, _} = Accounts.delete_account(account, by(owner))
      assert Repo.get(AdminAppeal, appeal).status == :closed
      assert %{"appeal" => %{"status" => "closed"}, "appealable" => false} = notice(member, "removed")
    end
  end

  def full(_account_id, _user_id), do: {:error, :member_limit}

  describe "someone locked" do
    test "is told why at sign-in, appeals without a session, and is unlocked", context do
      %{member: member, conn: conn, admin: admin} = context
      refused = locked(context)
      assert %{"reason" => "Spam", "locked_at" => _, "appeal" => nil, "token" => token} = refused

      assert appeal_lock(token).status == 201
      assert token |> appeal_lock() |> error(409) == "already_appealed"
      again = member.email |> log_in() |> json_response(403)
      assert %{"message" => "Not me", "status" => "open"} = again["locked"]["appeal"]

      {:ok, view, html} = conn |> browser(admin) |> live("/dev/dashboard/admin?nav=appeals")
      assert html =~ "Not me"
      view |> element("#admin-appeals button", "Reinstate") |> render_click() |> give_reason(view)
      assert render(view) =~ "reinstated"
      assert log_in(member.email).status == 200
      assert token |> appeal_lock() |> error(409) == "outdated"
    end

    test "is never decided by a group admin", context do
      %{owner: owner} = context
      %{"data" => %{"id" => id}} = context |> locked() |> Map.fetch!("token") |> appeal_lock() |> json_response(201)
      assert decide(owner, id, "reinstate").status == 404
    end

    test "gets no session with the token, and nothing with a wrong one", context do
      %{"token" => token} = locked(context)
      conn = build_conn() |> put_req_header("authorization", "Bearer " <> token)
      assert (conn |> get("/api/users/notices")).status == 401
      assert "nope" |> appeal_lock() |> error(422) == "invalid_token"
      assert nil |> appeal_lock() |> error(422) == "invalid_token"
    end

    test "passes two-factor before the reason shows", %{admin: admin, member: member} do
      member =
        member
        |> Ecto.Changeset.change(
          two_factor_enabled: true,
          totp_secret: NimbleTOTP.secret(),
          totp_enabled_at: DateTime.utc_now(:second)
        )
        |> Repo.update!()

      {:ok, _} = Locks.lock_user(member.id, by(admin, reason: "Spam"))
      first = log_in(member.email)
      assert %{"two_factor" => %{"challenge" => challenge}} = json_response(first, 200)
      refute first.resp_body =~ "Spam"

      code = fn code ->
        post(build_conn(), "/api/users/log_in/two_factor", %{
          challenge: challenge,
          method: "totp",
          code: code
        })
      end

      refute code.("000000").resp_body =~ "Spam"
      setup = %{challenge: challenge, method: "totp_setup", secret: "x", code: "1"}
      path = "/api/users/log_in/two_factor"
      assert build_conn() |> post(path, setup) |> error(401) == "method_not_enabled"
      assert build_conn() |> post(path <> "/totp", setup) |> error(401) == "setup_not_required"
      done = member.totp_secret |> NimbleTOTP.verification_code() |> code.()
      assert %{"locked" => %{"reason" => "Spam"}} = json_response(done, 403)
      assert (done |> recycle() |> get("/api/users/settings")).status == 401
    end

    test "cannot set up an authenticator", %{admin: admin, member: member} do
      Application.put_env(:${AppNameSnake}, :require_2fa, true)
      Application.put_env(:${AppNameSnake}, :allow_email_codes, false)

      on_exit(fn ->
        Application.put_env(:${AppNameSnake}, :require_2fa, false)
        Application.put_env(:${AppNameSnake}, :allow_email_codes, true)
      end)

      member = confirmed(member)
      %{challenge: challenge} = TwoFactor.challenge_payload(member)
      {:ok, _} = Locks.lock_user(member.id, by(admin))
      path = "/api/users/log_in/two_factor/totp"
      assert (build_conn() |> post(path, %{challenge: challenge})).status == 403
    end

    test "is told the same after a provider's page, in its popup and without one", context do
      %{member: member} = context
      Application.put_env(:${AppNameSnake}_${ApiNameSnake}, :oauth, github: [client_id: "id", client_secret: "s"])
      defaults = Req.default_options()
      Req.default_options(plug: &provider(&1, member.email))

      on_exit(fn ->
        Application.delete_env(:${AppNameSnake}_${ApiNameSnake}, :oauth)
        Application.put_env(:req, :default_options, defaults)
      end)

      profile = %{"id" => "7", "email" => member.email}
      {:ok, _} = OAuthAccounts.link(member, "github", profile, %{"access_token" => "t"})
      locked(context)

      popup = provider_sign_in(%{popup: "true"}).resp_body
      assert popup =~ "oauth_locked"
      assert popup =~ "Spam"

      [_ui, packed] = %{} |> provider_sign_in() |> redirected_to() |> String.split("/#locked=")
      assert %{"locked" => %{"reason" => "Spam"}} =
               packed |> Base.url_decode64!(padding: false) |> Jason.decode!()
    end

    defp provider_sign_in(params) do
      state = "state-#{System.unique_integer([:positive])}"
      {:ok, _} = Accounts.create_oauth_state(:github, state)
      get(build_conn(), "/oauth/github/callback", Map.merge(params, %{code: "c", state: state}))
    end

    defp provider(conn, email) do
      case conn.request_path do
        "/user" -> Req.Test.json(conn, %{id: 7, email: email})
        "/user/emails" -> Req.Test.json(conn, [%{email: email, primary: true, verified: true}])
        _token -> Req.Test.json(conn, %{access_token: "t"})
      end
    end

    test "is told the same by a passkey, and keeps fresh recovery codes", context do
      locked(context)
      user = Repo.get(User, context.member.id)
      {:ok, refused} = ${ApiNameCamel}.Passkeys.authenticate(build_conn(), user)
      assert %{"locked" => %{"reason" => "Spam"}} = json_response(refused, 403)
      {:ok, refused} = ${ApiNameCamel}.Passkeys.recovered(build_conn(), user, ["a-b"])
      assert %{"recovery_codes" => ["a-b"], "locked" => %{}} = json_response(refused, 403)
    end
  end

  describe "a disabled account" do
    test "is appealed by anyone in it and enabled for all", context do
      %{admin: admin, owner: owner, account: account, member: member} = context
      {:ok, _} = Locks.set_account_disabled(account.id, true, by(admin, reason: "Unpaid"))
      note = notice(member, "Acme was disabled")
      assert %{"reason" => "Unpaid", "appealable" => true, "dismissable" => false} = note
      {:ok, first} = Appeals.open(member, note["id"], "Paid now")
      {:ok, second} = Appeals.open(owner, notice(owner, "disabled")["id"], "Me too")

      assert decide(owner, second.id, "reinstate").status in [403, 404]
      assert {:ok, _} = Appeals.decide(first.id, :reinstate, by(admin))
      refute Accounts.account_disabled?(account.id)
      assert Repo.get(AdminAppeal, second.id).status == :reinstated
      assert notice(owner, "enabled again")["reason"] == "For a test"
    end

    test "disabled again leaves the older notice outdated", context do
      %{admin: admin, account: account, member: member} = context
      disable = &Locks.set_account_disabled(account.id, &1, by(admin))
      disable.(true)
      old = notice(member, "disabled")["id"]
      disable.(false)
      disable.(true)
      assert member |> appeal(old) |> error(409) == "outdated"
    end

    test "takes nobody back until it is enabled", context do
      %{admin: admin, account: account, member: member} = context
      id = removed(context)
      %{"data" => %{"id" => appeal}} = member |> appeal(id) |> json_response(201)
      {:ok, _} = Locks.set_account_disabled(account.id, true, by(admin))
      assert {:error, :account_disabled} = Appeals.decide(appeal, :reinstate, by(admin))
      assert Repo.get(AdminAppeal, appeal).status == :open
    end
  end

  test "an appeal cannot be deleted, nor changed once decided", context do
    id = removed(context)
    {:ok, appeal} = Appeals.open(context.member, id, "Please")

    assert_raise ${databaseError(Database)}, ~r/cannot be deleted/, fn -> Repo.delete(appeal) end

    assert_raise ${databaseError(Database)}, ~r/cannot be changed/, fn ->
      Repo.query!("UPDATE admin_appeals SET message = 'other'")
    end

    {:ok, _} = Appeals.decide(appeal.id, :decline, by(context.owner))

    assert_raise ${databaseError(Database)}, ~r/cannot be changed/, fn ->
      Repo.query!("UPDATE admin_appeals SET status = 'open'")
    end
  end

  test "notices come a page at a time", %{owner: owner, account: account, member: member} do
    for n <- 1..11, do: {:ok, _} = Accounts.rename_account(account, "N#{n}", by(owner))
    assert {rows, 12} = Notices.page(member)
    assert length(rows) == 10
    second = member |> api() |> get("/api/users/notices?page=1") |> json_response(200)
    assert length(second["data"]) == 2
  end
end
`;

/** Writes the admin log and appeals tests */
const add_auth_admin_log_tests = (appData: ApiAppData) => {
  const { AuthTestDir } = appData;

  return generateFiles(
    [
      [AuthTestDir, "admin_log_test.exs", admin_log_test(appData)],
      [AuthTestDir, "appeals_test.exs", appeals_test(appData)],
    ],
    "add_auth_admin_log_tests",
  );
};

export { add_auth_admin_log_tests };
