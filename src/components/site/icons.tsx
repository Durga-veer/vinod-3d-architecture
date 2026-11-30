export const WhatsAppIcon = () => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden>
    <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 12 12 0 0 0 4.6 4c1.7.7 2.4.8 3.2.7.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z" />
  </svg>
);

export const PhoneIcon = () => (
  <svg
    viewBox="0 0 24 24"
    className="h-5 w-5"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    aria-hidden
  >
    <path
      d="M5 3h3l2 5-2.5 1.5a11 11 0 0 0 5 5L14 12l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2Z"
      strokeLinejoin="round"
    />
  </svg>
);

export const BadgeIcon = ({ kind }: { kind: "shield" | "seal" }) =>
  kind === "shield" ? (
    <svg
      viewBox="0 0 48 48"
      className="h-12 w-12"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      aria-hidden
    >
      <path d="M24 4 7 10v12c0 11 7.3 18.6 17 22 9.7-3.4 17-11 17-22V10L24 4Z" />
      <path d="m16 24 6 6 11-12" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ) : (
    <svg
      viewBox="0 0 48 48"
      className="h-12 w-12"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      aria-hidden
    >
      <circle cx="24" cy="20" r="13" />
      <circle cx="24" cy="20" r="9" strokeDasharray="2 2.5" />
      <path d="m17 31-3 13 10-5 10 5-3-13" strokeLinejoin="round" />
      <text
        x="24"
        y="24"
        textAnchor="middle"
        fontSize="10"
        fill="currentColor"
        stroke="none"
        fontFamily="serif"
      >
        10
      </text>
    </svg>
  );
