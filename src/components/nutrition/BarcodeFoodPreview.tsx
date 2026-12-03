import type { Ref } from 'react';
import type { BarcodeFoodLookup } from '../../lib/openFoodFacts';
import './SharedFoodCapture.css';

interface BarcodeFoodPreviewProps {
  code: string;
  identity: BarcodeFoodLookup;
  headingRef?: Ref<HTMLHeadingElement>;
  onComplete: () => void;
}

export function BarcodeFoodPreview({ code, identity, headingRef, onComplete }: BarcodeFoodPreviewProps) {
  const { nombre, marca, nutrition, unidad, cantidadPorcion } = identity;
  const unit = unidad === 'gr' ? 'g' : unidad;
  const macros = nutrition && unit && nutrition.cantidad_base ? [
    nutrition.calorias && `${nutrition.calorias} kcal`,
    nutrition.proteina && `P ${nutrition.proteina} g`,
    nutrition.carbohidratos && `C ${nutrition.carbohidratos} g`,
    nutrition.grasa && `G ${nutrition.grasa} g`,
  ].filter(Boolean) : [];

  return <article className="shared-food-result barcode-food-preview" aria-label="Producto encontrado">
    <h3 ref={headingRef} tabIndex={headingRef ? -1 : undefined}>{nombre}</h3>
    {marca && <p>{marca}</p>}
    <p>Código {code}</p>
    {unit && nutrition?.cantidad_base && <p>Por {nutrition.cantidad_base} {unit}</p>}
    {macros.length > 0 && <p>{macros.join(' · ')}</p>}
    {unit && cantidadPorcion && <p>Porción del envase ({cantidadPorcion} {unit})</p>}
    <p>Información nutricional pendiente.</p>
    <button className="btn btn-primary" type="button" onClick={onComplete}>Completar desde la etiqueta</button>
  </article>;
}
