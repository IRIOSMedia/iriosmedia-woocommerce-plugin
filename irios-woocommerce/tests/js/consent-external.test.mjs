// "External consent platform" mode: the store's own consent platform (OneTrust, Cookiebot…) tells the plugin the
// shopper's answer with window.IriosWoo.setConsent(true | false), also before the plugin JS has loaded.
import { afterEach, describe, expect, it } from "vitest";
import { settle, storefront } from "./harness.mjs";

let store;
const open = (options) => (store = storefront({ consent: null, ...options, config: { consentMode: "external", consentCookie: "irios_consent", ...(options || {}).config } }));
afterEach(() => store && store.close());

/** The small window.IriosWoo the <head> defines before the plugin JS (Assets::early_context). */
function headQueue(w) {
  const q = [];
  const k = (n) => (...args) => q.push([n, args]);
  w.IriosWoo = { _queued: true, _queue: q, setConsent: k("setConsent"), track: k("track") };
}

describe("external consent platform", () => {
  it("without an answer there is no consent: no events and contextual ads", async () => {
    const { log } = open();
    await settle();

    expect(log.events).toEqual([]);
    expect(log.requests.filter((r) => r.startsWith("/wp-json/irios/v1/context"))).toEqual([]);
  });

  it("setConsent(true) stores the answer for the store and starts the tracking", async () => {
    const { log, window } = open();
    await settle();

    window.IriosWoo.setConsent(true);
    await settle();

    expect(window.document.cookie).toContain("irios_consent=1");
    expect(log.events.map((e) => e.id)).toContain("page-view");
  });

  it("setConsent(false) after a yes stops everything and reports the withdrawal", async () => {
    const { log, window } = open({ before: (w) => (w.document.cookie = "irios_consent=1; path=/") });
    await settle();
    expect(log.events.length).toBeGreaterThan(0);
    window.document.cookie = "irs1P=fc:6f9619ff-8b86-4d01-b42d-00cf4fc964ff; path=/";

    window.IriosWoo.setConsent(false);
    await settle();

    expect(window.document.cookie).toContain("irios_consent=0");
    expect(log.revocations).toHaveLength(1);
  });

  it("calls made before the plugin JS loaded are applied: the last answer, then the events", async () => {
    const { log, window } = open({
      before: (w) => {
        headQueue(w);
        w.IriosWoo.setConsent(false);
        w.IriosWoo.setConsent(true);
        w.IriosWoo.track({ id: "page-view", value: "/custom" });
      },
    });
    await settle();

    expect(window.document.cookie).toContain("irios_consent=1");
    expect(log.events.map((e) => e.value)).toContain("/custom");
    expect(typeof window.IriosWoo.setConsent).toBe("function");
    expect(window.IriosWoo._queued).toBeUndefined();
  });

  it("an answer given before loading wins over the context the <head> asked with the old answer", async () => {
    const uids = [{ namespace: "CRM", uid: "from-the-store" }];
    const { log } = open({
      context: { uids },
      before: (w) => {
        headQueue(w);
        w.__iriosWooContext = Promise.resolve({ uids: [{ namespace: "CRM", uid: "stale" }], events: [] });
        w.IriosWoo.setConsent(true);
      },
    });
    await settle();

    expect(log.requests.filter((r) => r.startsWith("/wp-json/irios/v1/context"))).toHaveLength(1);
    expect(log.events[0].uids).toEqual(uids);
  });

  it("in any other consent mode setConsent is ignored", async () => {
    const { log, window } = open({ config: { consentMode: "asesor_cookies" } });
    await settle();

    window.IriosWoo.setConsent(true);
    await settle();

    expect(window.document.cookie).not.toContain("irios_consent");
    expect(log.events).toEqual([]);
  });
});
