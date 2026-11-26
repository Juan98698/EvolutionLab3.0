/** CSS artwork carries the brand without images, user metrics or motion loops. */
export function StudioOrbit() {
  return <div className="studio-orbit" aria-hidden="true">
    <span className="studio-orbit-ring" /><span className="studio-orbit-ring" />
    <div className="studio-orbit-core"><span>Planifica</span><strong>entrena.</strong><span>Evoluciona</span></div>
    <span className="studio-orbit-point" />
  </div>;
}

export function StudioRings() {
  return <div className="studio-rings" aria-hidden="true"><span /><span /><span /></div>;
}
