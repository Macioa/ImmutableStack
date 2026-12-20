/**
 * Checks that use live keys: Infisical, the sign-in providers, payments and the local inbox.
 *
 * A provider without keys is shown as a "No key" warning. Providers block
 * automated sign-ins, so a check stops at the provider's own page and then asks the provider
 * whether it knows the app's keys. Payments only ever run with test keys.
 *
 * @module test/lib/local/checks_live
 * @example
 * ```js
 * import { LIVE_CHECKS } from "./checks_live.mjs";
 * ```
 */
import { setTimeout as sleep } from "node:timers/promises";
import { openMenu, signIn } from "../browser.mjs";
import { expectEqual } from "../checks.mjs";
import { PROVIDERS } from "../oauth.mjs";
import { PEOPLE } from "../seeds.mjs";
import { evidence } from "./evidence.mjs";

/** What each provider's own sign-in page shows once it has accepted the app */
const SIGN_IN_PAGES = {
  google: {
    host: "accounts.google.com",
    field: "input[name=identifier], input[name=Email], input[type=email]",
  },
  github: { host: "github.com", field: "#login_field" },
  microsoft: { host: "login.microsoftonline.com", field: "input[name=loginfmt]" },
  discord: { host: "discord.com", field: "input[name=email]" },
  linkedin: { host: "www.linkedin.com", field: "#username" },
  x: { host: "x.com", field: "input[name=text], [data-testid=OAuth_Consent_Button]" },
  facebook: { host: "www.facebook.com", field: "#email" },
};

const BAD_KEYS = [
  "invalid_client",
  "incorrect_client_credentials",
  "unauthorized_client",
  "no answer",
];

const keysOf = (group, names) => names.map((name) => `${group.toUpperCase()}_${name}`);

const needKeys =
  (wanted) =>
  ({ names }) => {
    const missing = wanted.filter((name) => !names.includes(name));
    return missing.length ? `No key: ${missing.join(", ")}` : null;
  };

const providerKeys = (provider) => keysOf(provider, ["CLIENT_ID", "CLIENT_SECRET"]);

const configured = ({ names }) =>
  Object.keys(PROVIDERS).filter((provider) => !needKeys(providerKeys(provider))({ names }));

const labels = (providers) => providers.map((provider) => PROVIDERS[provider].label);

const infisicalChecks = [
  {
    area: "Live keys",
    name: "Infisical cloud: only providers with keys there are offered",
    needs: ({ names }) =>
      configured({ names }).length ? null : "No key: none for sign-in in Infisical",
    run: async ({ page, auth, names }) => {
      const response = await page.request.get(`${auth}/api/oauth/providers`),
        { data } = await response.json(),
        want = labels(configured({ names }));
      expectEqual(data.map(({ label }) => label).join(), want.join(), "Providers offered");
      await openMenu(page, "Sign In");
      await page.getByRole("button", { name: `Continue with ${want.at(-1)}` }).waitFor();
      expectEqual(
        await page.getByRole("button", { name: /^Continue with/ }).count(),
        want.length,
        "Sign-in buttons",
      );
    },
  },
];

const opensProvider = (provider) => {
  const { label } = PROVIDERS[provider],
    { host, field } = SIGN_IN_PAGES[provider];
  return {
    area: "Live keys",
    name: `${label}: opens its real sign-in page and knows the app's keys`,
    needs: needKeys(providerKeys(provider)),
    run: async ({ page, keyAnswers }) => {
      const answer = keyAnswers[provider] || "no answer",
        _menu = await openMenu(page, "Sign In"),
        [popup] = await Promise.all([
          page.waitForEvent("popup"),
          page.getByRole("button", { name: `Continue with ${label}` }).click(),
        ]);
      await popup.waitForURL((url) => url.host === host || url.host.endsWith(`.${host}`));
      await popup.locator(field).first().waitFor();
      if (BAD_KEYS.includes(answer)) throw new Error(`${label} refused the app's keys: ${answer}`);
      return popup;
    },
  };
};

/** Runs fetch inside the UI, so the request carries the signed-in user like the app's own */
const call = (page, url, { method = "GET", body } = {}) =>
  page.evaluate(
    async ([address, options]) => {
      const response = await fetch(address, options),
        text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null };
    },
    [
      url,
      {
        method,
        credentials: "include",
        headers: { "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      },
    ],
  );

const accountId = async (page, auth, name) => {
  const { body } = await call(page, `${auth}/api/accounts`),
    list = Array.isArray(body) ? body : body.data,
    { id } = list.find((account) => account.name === name) || {};
  if (!id) throw new Error(`No account named ${name}`);
  return id;
};

const planNames = ({ body }) => body.data.subscriptions.map(({ plan }) => plan.name);

const planCheck = {
  area: "Payments",
  name: "Plans: an account's team plan covers its subaccount, and others are refused",
  run: async ({ page, newPage, auth, billing }) => {
    const _user = await signIn(page, PEOPLE.accountAdmin),
      east = await accountId(page, auth, "Acme East"),
      url = `${billing}/api/payments/entitlements?account_id=${east}`,
      covered = await call(page, url),
      plans = await call(page, `${billing}/api/payments/plans?account_id=${east}`),
      stranger = await newPage({}),
      _outsider = await signIn(stranger, PEOPLE.outsider),
      refused = await call(stranger, url);
    await stranger.context().close();
    expectEqual(planNames(covered).join(), "Team Monthly", "Acme East's plans");
    expectEqual(refused.status, 403, "Another account's user");
    await evidence(page, "Plans and who they cover", [
      ["Plan Acme pays for", "Team Monthly"],
      ["Acme East, a subaccount, has", planNames(covered).join()],
      ["A user from another account", `refused (${refused.status})`],
      ["Plans on offer", plans.body.data.subscription_plans.map(({ name }) => name).join(", ")],
    ]);
  },
};

/** Stripe's smallest charge is 50 cents, so the check sells a plan of its own */
const addPlan = async ({ page, auth, billing }, provider) => {
  const _user = await signIn(page, PEOPLE.accountAdmin),
    account_id = await accountId(page, auth, "Acme"),
    { status, body } = await call(page, `${billing}/api/payments/plans`, {
      method: "POST",
      body: {
        kind: "purchase",
        account_id,
        plan: { name: `Test ${provider}`, price: "5.00", currency: "USD", coverage: "self" },
      },
    });
  expectEqual(status, 201, "Adding a plan");
  return { account_id, plan_id: body.data.id };
};

const startCheckout = async (context, provider) => {
  const plan = await addPlan(context, provider),
    { status, body } = await call(context.page, `${context.billing}/api/payments/checkout`, {
      method: "POST",
      body: { ...plan, provider, plan_kind: "purchase" },
    });
  if (status !== 201)
    throw new Error(`Checkout was refused: ${JSON.stringify(body).slice(0, 200)}`);
  return body.data;
};

const paymentStatus = async (page, url, tries = 20) => {
  const { body } = await call(page, url),
    { status } = body.data || {};
  if (status === "paid" || !tries) return status;
  await sleep(1500);
  return paymentStatus(page, url, tries - 1);
};

/** Stripe's published test card: no real card works with a test key, and no money moves */
const payWithTestCard = async (page) => {
  await page.locator("#cardNumber").fill("4242 4242 4242 4242");
  await page.locator("#cardExpiry").fill("12 / 40");
  await page.locator("#cardCvc").fill("123");
  await page.locator("#billingName").fill("Test Person");
  if (await page.locator("#billingPostalCode").count())
    await page.locator("#billingPostalCode").fill("60601");
  await page.locator("button[type=submit]").first().click();
};

const onlyTestKeys = (provider, wanted) => (context) => {
  const missing = needKeys(wanted)(context),
    live = context.keyAnswers[provider] === "live";
  return (
    missing || (live ? "Infisical has a live key; this check only runs with a test key" : null)
  );
};

const paymentChecks = [
  {
    area: "Payments",
    name: "Stripe: a test card pays for a plan",
    needs: onlyTestKeys("stripe", ["STRIPE_SECRET_KEY"]),
    run: async (context) => {
      const { page, uiUrl, billing } = context,
        { id, checkout_url } = await startCheckout(context, "stripe");
      await page.goto(checkout_url);
      await payWithTestCard(page);
      await page.waitForURL((url) => url.href.startsWith(uiUrl), { timeout: 60_000 });
      expectEqual(
        await paymentStatus(page, `${billing}/api/payments/${id}`),
        "paid",
        "The payment",
      );
      await evidence(page, "Stripe test payment", [
        ["Plan", "Test stripe, $5.00"],
        ["Card", "Stripe's test card"],
        ["Payment", "paid"],
      ]);
    },
  },
  {
    area: "Payments",
    name: "PayPal: opens the sandbox checkout",
    needs: onlyTestKeys("paypal", ["PAYPAL_CLIENT_ID", "PAYPAL_SECRET"]),
    run: async (context) => {
      const { page } = context,
        { checkout_url } = await startCheckout(context, "paypal");
      await page.goto(checkout_url);
      await page.waitForURL(/sandbox\.paypal\.com/);
      await page.locator("#email, #login_email, input[type=email]").first().waitFor();
    },
  },
];

const inbox = async ({ page, mailpit }, email, tries = 20) => {
  const response = await page.request.get(
      `${mailpit}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`,
    ),
    { messages } = await response.json();
  if (messages.length) return messages[0];
  if (!tries) throw new Error(`No email for ${email} in the local inbox`);
  await sleep(1000);
  return inbox({ page, mailpit }, email, tries - 1);
};

const openEmail = async ({ page, mailpit }, { ID, Subject }) => {
  await page.goto(`${mailpit}/view/${ID}`);
  await page.getByText(Subject).first().waitFor();
};

const emailCheck = {
  area: "Email",
  name: "Mailpit: a password reset email arrives in the local inbox",
  run: async (context) => {
    const { page } = context;
    await openMenu(page, "Sign In");
    await page.getByText("Forgot password?").click();
    await page.getByPlaceholder("Email").fill(PEOPLE.member);
    await page.getByRole("button", { name: "Email me a reset link" }).click();
    await page.getByText("Check your email").waitFor();
    await openEmail(context, await inbox(context, PEOPLE.member));
  },
};

const LIVE_CHECKS = [
  ...infisicalChecks,
  ...Object.keys(PROVIDERS).map(opensProvider),
  planCheck,
  ...paymentChecks,
  emailCheck,
];

export { LIVE_CHECKS, configured };
