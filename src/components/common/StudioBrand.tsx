/** Shared wordmark; the decorative Orbit symbol is omitted from its accessible name. */
export function StudioBrand({ subtitle }: { subtitle?: string }) {
  return <>
    <img className="studio-brand-mark" src="/brand/orbita.svg" width="28" height="28" alt="" aria-hidden="true" />
    <span className="studio-brand-copy">evolution<span>lab</span>{subtitle && <small>{subtitle}</small>}</span>
  </>;
}
