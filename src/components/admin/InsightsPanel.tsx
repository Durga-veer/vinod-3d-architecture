import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { pct } from "@/lib/analytics";
import { getInsights, type Insights } from "@/lib/insights.functions";
import { formatINR } from "@/lib/quote-math";

/*
 * Chart conventions (see the dataviz guide): one series per chart, never two y-axes;
 * bronze single-series marks (validated: >= 3:1 against the card surface); solid hairline
 * grid; 2px lines, 4px rounded bar ends; values readable as text or in the table view,
 * so tooltips only ever add detail.
 */
const MARK = "#c89d66";
const GRID = "oklch(0.72 0.085 70 / 14%)";
const INK_MUTED = "#b5b0a8";

type Days = 7 | 30 | 90;
const PERIODS: { days: Days; label: string }[] = [
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
];

const FEATURE_LABEL: Record<string, string> = {
  site_assistant: "Website assistant",
  lead_assist: "Lead follow-ups",
  quote_wording: "Quote wording",
  diary_polish: "Diary polish",
};

const shortDay = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const compactINR = (n: number) =>
  n >= 1e7 ? `₹${(n / 1e7).toFixed(2)} Cr` : n >= 1e5 ? `₹${(n / 1e5).toFixed(1)} L` : formatINR(n);

export function InsightsPanel() {
  const fetchInsights = useServerFn(getInsights);
  const [days, setDays] = useState<Days>(30);
  const [table, setTable] = useState(false);
  const q = useQuery({
    queryKey: ["admin-insights", days],
    queryFn: () => fetchInsights({ data: { days } }),
    // keep the last render (dimmed) while a new period loads: no skeleton flash
    placeholderData: keepPreviousData,
  });

  return (
    <div className="space-y-6">
      {/* one filter row scopes everything below */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Period"
          className="flex gap-1 rounded-lg border border-border p-1"
        >
          {PERIODS.map((p) => (
            <button
              key={p.days}
              type="button"
              aria-pressed={days === p.days}
              onClick={() => setDays(p.days)}
              className={`rounded-md px-3 py-1.5 text-sm transition ${days === p.days ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          Anonymous, cookie-free analytics · visits = browser sessions
        </p>
      </div>

      {q.isLoading && <p className="text-sm text-muted-foreground">Loading insights…</p>}
      {q.isError && <p className="text-sm text-muted-foreground">Couldn't load insights.</p>}
      {q.data && (
        <div className={`space-y-6 transition-opacity ${q.isFetching ? "opacity-60" : ""}`}>
          <Kpis d={q.data} />
          <div className="grid gap-6 lg:grid-cols-2">
            <ChartCard title="Visits per day" action={<TableToggle on={table} set={setTable} />}>
              {table ? <DailyTable d={q.data} /> : <VisitsChart d={q.data} />}
            </ChartCard>
            <ChartCard title="Enquiries per day" action={<TableToggle on={table} set={setTable} />}>
              {table ? <DailyTable d={q.data} /> : <EnquiriesChart d={q.data} />}
            </ChartCard>
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <ChartCard title="Enquiry funnel">
              <Funnel d={q.data} />
            </ChartCard>
            <ChartCard title="Where enquiries come from">
              <Ranked
                rows={q.data.leadSources.map((r) => ({ label: r.source, value: r.count }))}
                unit="enquiries"
                empty="No enquiries in this period."
              />
            </ChartCard>
            <ChartCard title="Where visitors come from">
              <Ranked
                rows={q.data.channels.map((r) => ({ label: r.channel, value: r.sessions }))}
                unit="visits"
                empty="No visits recorded yet."
              />
              {q.data.campaigns.length > 0 && (
                <p className="mt-3 text-xs text-muted-foreground">
                  Campaigns: {q.data.campaigns.map((c) => `${c.value} (${c.sessions})`).join(", ")}
                </p>
              )}
            </ChartCard>
            <ChartCard title="Devices">
              <Ranked
                rows={q.data.devices.map((r) => ({
                  label: r.value[0]!.toUpperCase() + r.value.slice(1),
                  value: r.sessions,
                }))}
                unit="visits"
                empty="No visits recorded yet."
              />
            </ChartCard>
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <ChartCard title="Website actions">
              <dl className="grid grid-cols-3 gap-3 text-sm">
                <Mini label="WhatsApp taps" value={q.data.actions.whatsapp} />
                <Mini label="Call taps" value={q.data.actions.calls} />
                <Mini label="Assistant chats" value={q.data.actions.assistant} />
              </dl>
              <p className="mt-3 text-xs text-muted-foreground">Counted once per visit.</p>
            </ChartCard>
            <ChartCard title="AI usage">
              {q.data.ai.length === 0 ? (
                <p className="text-sm text-muted-foreground">No AI requests in this period.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-muted-foreground">
                      <th className="pb-2 font-normal">Feature</th>
                      <th className="pb-2 text-right font-normal">Requests</th>
                      <th className="pb-2 text-right font-normal">Failed</th>
                    </tr>
                  </thead>
                  <tbody className="tabular-nums">
                    {q.data.ai.map((r) => (
                      <tr key={r.feature} className="border-t border-border">
                        <td className="py-1.5">{FEATURE_LABEL[r.feature] ?? r.feature}</td>
                        <td className="py-1.5 text-right">{r.calls}</td>
                        <td className="py-1.5 text-right text-muted-foreground">{r.failed}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </ChartCard>
          </div>
          {q.data.topPages.length > 0 && (
            <ChartCard title="Most viewed pages">
              <Ranked
                rows={q.data.topPages.map((r) => ({ label: r.value, value: r.sessions }))}
                unit="visits"
                empty=""
              />
            </ChartCard>
          )}
        </div>
      )}
    </div>
  );
}

function Kpis({ d }: { d: Insights }) {
  const conv = pct(d.funnel.enquiries, d.funnel.visits);
  return (
    <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <Tile label="Visits" value={d.funnel.visits.toLocaleString("en-IN")} />
      <Tile
        label="Enquiries"
        value={d.funnel.enquiries.toLocaleString("en-IN")}
        note={d.funnel.visits ? `${conv}% of visits` : undefined}
      />
      <Tile label="Quotes sent" value={String(d.funnel.quotesSent)} />
      <Tile label="Won" value={compactINR(d.money.wonValue)} note={`${d.funnel.won} accepted`} />
      <Tile
        label="Collected"
        value={compactINR(d.money.collected)}
        note={
          d.money.overdue > 0 ? `${compactINR(d.money.overdue)} overdue now` : "payments received"
        }
      />
      <Tile label="Awaiting reply" value={compactINR(d.money.openPipeline)} note="open quotes" />
    </dl>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note?: string | undefined }) {
  return (
    <div className="glass rounded-xl p-4 shadow-rim">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      {/* proportional figures in the UI sans for headline numbers */}
      <dd className="mt-1 font-sans text-2xl font-semibold">{value}</dd>
      {note && <dd className="mt-0.5 text-[11px] text-muted-foreground">{note}</dd>}
    </div>
  );
}

function Mini({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-border bg-background/40 p-3">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-xl font-semibold">{value.toLocaleString("en-IN")}</dd>
    </div>
  );
}

function ChartCard({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="glass rounded-2xl p-5 shadow-rim">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function TableToggle({ on, set }: { on: boolean; set: (v: boolean) => void }) {
  return (
    <button
      type="button"
      onClick={() => set(!on)}
      className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
    >
      {on ? "Show chart" : "Show table"}
    </button>
  );
}

function ChartTooltip({
  active,
  payload,
  label,
  unit,
}: {
  active?: boolean;
  payload?: { value?: number }[];
  label?: string;
  unit: string;
}) {
  if (!active || !payload?.length) return null;
  const v = payload[0]?.value ?? 0;
  return (
    <div className="rounded-md border border-border bg-background/95 px-3 py-2 text-xs shadow-rim">
      <p className="text-muted-foreground">{label ? shortDay(label) : ""}</p>
      <p className="font-semibold text-foreground">
        {v.toLocaleString("en-IN")} {unit}
      </p>
    </div>
  );
}

const axisProps = {
  tick: { fill: INK_MUTED, fontSize: 11 },
  tickLine: false,
  axisLine: { stroke: GRID },
} as const;

function VisitsChart({ d }: { d: Insights }) {
  return (
    // fixed height includes the x-axis band, so no nested scroll
    <div className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={d.series} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="day" tickFormatter={shortDay} minTickGap={24} {...axisProps} />
          <YAxis allowDecimals={false} width={44} {...axisProps} axisLine={false} />
          <Tooltip
            content={<ChartTooltip unit="visits" />}
            cursor={{ stroke: INK_MUTED, strokeWidth: 1 }}
          />
          <Area
            type="monotone"
            dataKey="visits"
            stroke={MARK}
            strokeWidth={2}
            fill={MARK}
            fillOpacity={0.14}
            activeDot={{ r: 4, stroke: "#1b2026", strokeWidth: 2, fill: MARK }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function EnquiriesChart({ d }: { d: Insights }) {
  return (
    <div className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={d.series}
          margin={{ top: 8, right: 8, bottom: 0, left: -16 }}
          barCategoryGap={2}
        >
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="day" tickFormatter={shortDay} minTickGap={24} {...axisProps} />
          <YAxis allowDecimals={false} width={44} {...axisProps} axisLine={false} />
          <Tooltip
            content={<ChartTooltip unit="enquiries" />}
            cursor={{ fill: "oklch(0.72 0.085 70 / 8%)" }}
          />
          <Bar
            dataKey="enquiries"
            fill={MARK}
            radius={[4, 4, 0, 0]}
            maxBarSize={18}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function DailyTable({ d }: { d: Insights }) {
  return (
    <div className="max-h-56 overflow-y-auto">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-background/95">
          <tr className="text-left text-xs text-muted-foreground">
            <th className="py-1 font-normal">Day</th>
            <th className="py-1 text-right font-normal">Visits</th>
            <th className="py-1 text-right font-normal">Enquiries</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {[...d.series].reverse().map((r) => (
            <tr key={r.day} className="border-t border-border">
              <td className="py-1">{shortDay(r.day)}</td>
              <td className="py-1 text-right">{r.visits}</td>
              <td className="py-1 text-right">{r.enquiries}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Funnel({ d }: { d: Insights }) {
  const steps = [
    { label: "Visits", value: d.funnel.visits },
    { label: "Used the estimator", value: d.funnel.estimator },
    { label: "Sent an enquiry", value: d.funnel.enquiries },
    { label: "Quote sent", value: d.funnel.quotesSent },
    { label: "Won", value: d.funnel.won },
  ];
  const max = Math.max(1, ...steps.map((s) => s.value));
  return (
    <ol className="space-y-2.5">
      {steps.map((s, i) => {
        const prev = i > 0 ? steps[i - 1]!.value : 0;
        return (
          <li key={s.label} title={`${s.label}: ${s.value.toLocaleString("en-IN")}`}>
            <div className="flex items-baseline justify-between text-xs">
              <span>{s.label}</span>
              <span className="tabular-nums text-muted-foreground">
                <span className="font-semibold text-foreground">
                  {s.value.toLocaleString("en-IN")}
                </span>
                {i > 0 && prev > 0 && <> · {pct(s.value, prev)}% of previous</>}
              </span>
            </div>
            <div className="mt-1 h-2.5 rounded-full bg-primary/10">
              <div
                className="h-full rounded-full"
                style={{
                  width: `${Math.max(s.value > 0 ? 2 : 0, (s.value / max) * 100)}%`,
                  background: MARK,
                }}
              />
            </div>
          </li>
        );
      })}
      <li className="pt-1 text-[11px] text-muted-foreground">
        Quotes and wins also include enquiries from earlier periods.
      </li>
    </ol>
  );
}

function Ranked({
  rows,
  unit,
  empty,
}: {
  rows: { label: string; value: number }[];
  unit: string;
  empty: string;
}) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  const max = Math.max(1, ...rows.map((r) => r.value));
  const total = rows.reduce((s, r) => s + r.value, 0);
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.label} title={`${r.label}: ${r.value.toLocaleString("en-IN")} ${unit}`}>
          <div className="flex items-baseline justify-between gap-3 text-xs">
            <span className="truncate">{r.label}</span>
            <span className="shrink-0 tabular-nums text-muted-foreground">
              <span className="font-semibold text-foreground">
                {r.value.toLocaleString("en-IN")}
              </span>{" "}
              · {pct(r.value, total)}%
            </span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-primary/10">
            <div
              className="h-full rounded-full"
              style={{ width: `${(r.value / max) * 100}%`, background: MARK }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
