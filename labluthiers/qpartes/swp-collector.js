/* LuthierFlow SWP collector v0.2
 * Convierte los eventos del widget en sobres v0.2 y los envía a la API si está
 * disponible. Si no hay red, quedan en localStorage y se pueden descargar.
 *
 * Uso:
 *   <script src="./swp-collector.js"></script>
 *   LFCollect.setTask("T2")
 *   LFCollect.discrepancy({...})
 *   LFCollect.download()
 */
(() => {
  const CATALOG_ID = "buffet-crampon-repair-parts-2018";
  const EVENTS_KEY = "lf-swp-events-v02";
  const SESSION_KEY = "lf-swp-session";
  const API_EVENTS = "/api/catalog/events";
  const API_OBSERVATIONS = "/api/catalog/observations";

  const uuid = () => {
    if (crypto && crypto.randomUUID) return crypto.randomUUID();
    return "id-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
  };

  const sessionId = (() => {
    try {
      const existing = sessionStorage.getItem(SESSION_KEY);
      if (existing) return existing;
      const created = uuid();
      sessionStorage.setItem(SESSION_KEY, created);
      return created;
    } catch {
      return uuid();
    }
  })();

  const read = () => {
    try {
      return JSON.parse(localStorage.getItem(EVENTS_KEY) || "[]");
    } catch {
      return [];
    }
  };

  const write = (events) => {
    try {
      localStorage.setItem(EVENTS_KEY, JSON.stringify(events.slice(-500)));
    } catch {
      /* almacenamiento lleno o bloqueado */
    }
  };

  const post = async (url, body) => {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      keepalive: true,
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    return response.json().catch(() => ({}));
  };

  const send = async (event) => {
    if (location.protocol !== "http:" && location.protocol !== "https:") return false;
    try {
      await post(API_EVENTS, event);
      event.sent = true;
      return true;
    } catch {
      return false;
    }
  };

  const record = async (type, payload) => {
    const event = {
      event_id: uuid(),
      schema_version: "0.2.0",
      type,
      occurred_at: new Date().toISOString(),
      session_id: sessionId,
      catalog_id: CATALOG_ID,
      task_id: window.LF_TASK || undefined,
      lang: document.documentElement.lang || "es",
      app_version: "swp-0.2",
      consent: true,
      payload,
      sent: false,
    };
    const events = read();
    events.push(event);
    write(events);
    const ok = await send(event);
    if (ok) write(events);
    document.dispatchEvent(new CustomEvent("lf:event", { detail: event }));
    return event;
  };

  const flush = async () => {
    const events = read();
    let sent = 0;
    for (const event of events) {
      if (event.sent) continue;
      if (await send(event)) sent += 1;
    }
    write(events);
    return sent;
  };

  const download = () => {
    const lines = read().map((event) => JSON.stringify(event)).join("\n") + "\n";
    const blob = new Blob([lines], { type: "application/x-ndjson" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "luthierflow-events-v02.jsonl";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  };

  const clear = () => {
    localStorage.removeItem(EVENTS_KEY);
  };

  const discrepancy = async (data) => {
    const observation = {
      observation_id: uuid(),
      catalog_id: CATALOG_ID,
      target_type: data.target_type || "oem_part",
      target_id: data.target_id || data.code || "",
      field: data.field || "",
      catalog_value: data.catalog_value ?? null,
      observed_value: data.observed_value ?? null,
      unit: data.unit || null,
      method: data.method || "visual",
      severity: data.severity || "warning",
      status: "pending_review",
      notes: data.notes || "",
      contributor: data.contributor || "swp",
      created_at: new Date().toISOString(),
    };
    await record("part:discrepancy", observation);
    if (location.protocol === "http:" || location.protocol === "https:") {
      try {
        await post(API_OBSERVATIONS, observation);
      } catch {
        /* queda en el JSONL para revisión */
      }
    }
    return observation;
  };

  document.addEventListener("part:search", (event) => record("part:search", event.detail));
  document.addEventListener("part:select", (event) => record("part:select", event.detail));
  document.addEventListener("part:miss", (event) => record("part:miss", event.detail));
  document.addEventListener("order:change", (event) =>
    record("order:change", { items: event.detail.items || [] })
  );
  document.addEventListener("part:miss:clear", () => clear());

  const alias = async (data) =>
    discrepancy({
      target_type: "alias",
      target_id: data.code,
      field: "alias",
      catalog_value: data.current || null,
      observed_value: data.alias,
      unit: null,
      method: data.method || "despiece",
      notes: "Sistema propuesto: " + (data.system || "name_es") + ". " + (data.notes || ""),
    });

  window.LFCollect = {
    setTask: (task) => {
      window.LF_TASK = task;
    },
    record,
    discrepancy,
    alias,
    flush,
    download,
    clear,
    count: () => read().length,
  };
})();
