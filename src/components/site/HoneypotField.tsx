/**
 * Off-screen field that people never see or fill, but form-filling bots do.
 * `submitEnquiryLead` silently drops any submission where `website` has a value.
 */
export function HoneypotField() {
  return (
    <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
      <label>
        Leave this empty
        <input type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
      </label>
    </div>
  );
}
