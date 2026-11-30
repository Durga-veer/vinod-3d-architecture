import {
  amountInWords,
  formatINR,
  lineAmount,
  quoteTotals,
  type QuoteLine,
} from "@/lib/quote-math";

export type QuoteDocumentProps = {
  quoteNumber: string;
  issuedOn: string;
  validUntil: string;
  clientName: string;
  clientPhone: string;
  clientEmail: string;
  siteLocation: string;
  projectType: string;
  builtUpArea: number | null;
  items: QuoteLine[];
  gstPercent: number;
  discount: number;
  terms: string;
  businessPhone: string;
  status: string;
};

const fmtDate = (iso: string) =>
  iso
    ? new Date(iso).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "";

/**
 * The quotation as the client sees it: a light A4 page on screen and on paper.
 * Uses fixed print-safe colours rather than the dark site theme. Print with the
 * browser's "Save as PDF" to get a file to send.
 */
export function QuoteDocument(p: QuoteDocumentProps) {
  const t = quoteTotals(p.items, { gstPercent: p.gstPercent, discount: p.discount });
  const draft = p.status === "draft";

  return (
    <article className="quote-doc relative mx-auto w-full max-w-[210mm] overflow-hidden rounded-sm bg-white p-8 text-[13px] leading-relaxed text-[#1d1d1f] shadow-2xl md:p-12">
      {draft && (
        <span
          aria-hidden
          className="pointer-events-none absolute right-6 top-6 rotate-6 rounded border-2 border-[#c4bba9] px-3 py-1 text-xs font-bold uppercase tracking-[0.3em] text-[#b4aa97]"
        >
          Draft
        </span>
      )}

      <header className="flex flex-wrap items-start justify-between gap-6 border-b-2 border-[#a87b44] pb-6">
        <div>
          <div className="font-display text-3xl tracking-wide text-[#1d1d1f]">
            Vinod <span className="text-[#a87b44]">Constructions</span>
          </div>
          <p className="mt-1 text-[12px] text-[#5d574e]">
            Builders &amp; Contractors · Hyderabad, Telangana
          </p>
          <p className="text-[12px] text-[#5d574e]">Phone: {p.businessPhone}</p>
        </div>
        <div className="text-right">
          <div className="font-display text-2xl uppercase tracking-[0.2em] text-[#a87b44]">
            Quotation
          </div>
          <dl className="mt-2 grid grid-cols-[auto_auto] justify-end gap-x-3 text-[12px]">
            <dt className="text-[#5d574e]">Quote no.</dt>
            <dd className="font-semibold">{p.quoteNumber}</dd>
            <dt className="text-[#5d574e]">Date</dt>
            <dd>{fmtDate(p.issuedOn)}</dd>
            {p.validUntil && (
              <>
                <dt className="text-[#5d574e]">Valid until</dt>
                <dd>{fmtDate(p.validUntil)}</dd>
              </>
            )}
          </dl>
        </div>
      </header>

      <section className="mt-6 grid gap-6 sm:grid-cols-2">
        <div>
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#a87b44]">
            Prepared for
          </h2>
          <p className="mt-1 text-[15px] font-semibold">{p.clientName}</p>
          <p>{p.clientPhone}</p>
          {p.clientEmail && <p>{p.clientEmail}</p>}
        </div>
        <div>
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#a87b44]">
            Project
          </h2>
          <p className="mt-1 text-[15px] font-semibold">{p.projectType}</p>
          {p.siteLocation && <p>Site: {p.siteLocation}</p>}
          {p.builtUpArea && <p>Built-up area: {p.builtUpArea.toLocaleString("en-IN")} sq ft</p>}
        </div>
      </section>

      <table className="mt-8 w-full border-collapse text-left">
        <thead>
          <tr className="border-y border-[#d9d1c3] bg-[#f6f2eb] text-[11px] uppercase tracking-wider text-[#5d574e]">
            <th className="w-8 px-2 py-2 font-semibold">#</th>
            <th className="px-2 py-2 font-semibold">Description</th>
            <th className="px-2 py-2 text-right font-semibold">Qty</th>
            <th className="px-2 py-2 font-semibold">Unit</th>
            <th className="px-2 py-2 text-right font-semibold">Rate</th>
            <th className="px-2 py-2 text-right font-semibold">Amount</th>
          </tr>
        </thead>
        <tbody>
          {p.items.length === 0 && (
            <tr>
              <td colSpan={6} className="px-2 py-6 text-center text-[#8a8378]">
                No line items yet.
              </td>
            </tr>
          )}
          {p.items.map((l, i) => (
            <tr key={i} className="break-inside-avoid border-b border-[#ece6db] align-top">
              <td className="px-2 py-2 text-[#8a8378]">{i + 1}</td>
              <td className="px-2 py-2">{l.description}</td>
              <td className="px-2 py-2 text-right tabular-nums">
                {l.quantity.toLocaleString("en-IN")}
              </td>
              <td className="px-2 py-2">{l.unit}</td>
              <td className="px-2 py-2 text-right tabular-nums">{formatINR(l.rate)}</td>
              <td className="px-2 py-2 text-right font-medium tabular-nums">
                {formatINR(lineAmount(l))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <section className="mt-4 flex justify-end break-inside-avoid">
        <dl className="grid w-full max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-1 tabular-nums">
          <dt className="text-[#5d574e]">Subtotal</dt>
          <dd className="text-right">{formatINR(t.subtotal)}</dd>
          {t.discount > 0 && (
            <>
              <dt className="text-[#5d574e]">Discount</dt>
              <dd className="text-right">− {formatINR(t.discount)}</dd>
              <dt className="text-[#5d574e]">Taxable value</dt>
              <dd className="text-right">{formatINR(t.taxable)}</dd>
            </>
          )}
          <dt className="text-[#5d574e]">GST @ {p.gstPercent}%</dt>
          <dd className="text-right">{formatINR(t.gst)}</dd>
          <dt className="mt-2 border-t-2 border-[#a87b44] pt-2 text-[15px] font-semibold">Total</dt>
          <dd className="mt-2 border-t-2 border-[#a87b44] pt-2 text-right text-[15px] font-bold">
            {formatINR(t.total)}
          </dd>
        </dl>
      </section>
      <p className="mt-2 text-right text-[12px] italic text-[#5d574e]">{amountInWords(t.total)}</p>

      {p.terms.trim() && (
        <section className="mt-8 break-inside-avoid">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#a87b44]">
            Terms &amp; conditions
          </h2>
          <p className="mt-2 whitespace-pre-line text-[12px] text-[#3d3933]">{p.terms}</p>
        </section>
      )}

      <footer className="mt-12 flex flex-wrap items-end justify-between gap-6 break-inside-avoid text-[12px]">
        <p className="max-w-xs text-[#8a8378]">
          This quotation is an estimate based on the information available today. The final contract
          value is confirmed after site survey and drawings.
        </p>
        <div className="text-center">
          <div className="h-12 w-48 border-b border-[#8a8378]" />
          <p className="mt-1">For Vinod Constructions</p>
          <p className="text-[#8a8378]">Authorised signatory</p>
        </div>
      </footer>
    </article>
  );
}
