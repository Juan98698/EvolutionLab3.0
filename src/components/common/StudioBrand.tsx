/** Shared wordmark; the decorative monogram is omitted from its accessible name. */
export function StudioBrand({ subtitle }: { subtitle?: string }) {
  return <>
    <span className="studio-brand-mark" aria-hidden="true">e.</span>
    <span className="studio-brand-copy">evolution<span>lab</span>{subtitle && <small>{subtitle}</small>}</span>
  </>;
}
