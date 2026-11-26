import { StudioOrbit } from '../common/StudioArtwork';

/** A brand illustration of the training cycle, with no simulated user metrics. */
export function StudioWelcome() {
  return <section className="studio-auth-intro" aria-labelledby="studio-auth-title">
    <p className="studio-eyebrow studio-welcome-eyebrow"><span aria-hidden="true" />Tu espacio de entrenamiento</p>
    <h1 id="studio-auth-title">La próxima<br />versión de ti<br /><em>empieza hoy.</em></h1>
    <p className="studio-auth-lead">Una dirección clara.<br />Un entrenamiento a la vez.</p>
    <StudioOrbit />
    <div id="studio-method" className="studio-method">
      <div><span aria-hidden="true">01</span><div><h2>Encuentra tu dirección</h2><p>Tu plan, tus ejercicios y tus objetivos, conectados.</p></div></div>
      <div><span aria-hidden="true">02</span><div><h2>Haz que cada sesión cuente</h2><p>Registra tu esfuerzo y retoma desde donde lo dejaste.</p></div></div>
      <div><span aria-hidden="true">03</span><div><h2>Aprende de tu progreso</h2><p>Entrena a tu ritmo, por tu cuenta o con tu entrenador.</p></div></div>
    </div>
    <p className="studio-auth-footnote">Para atletas independientes y entrenadores.</p>
  </section>;
}
