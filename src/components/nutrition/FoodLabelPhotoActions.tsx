import { useRef, type ChangeEvent, type ReactNode } from 'react';
import { isFoodLabelPhoto } from '../../lib/nutritionLabel';
import './FoodLabelPhotoActions.css';

interface FoodLabelPhotoActionsProps {
  children?: ReactNode;
  showPhotos?: boolean;
  disabled: boolean;
  hasPhoto?: boolean;
  primaryCamera?: boolean;
  uploadLabel: string;
  onOpenPicker?: () => void;
  onPhoto: (photo: File) => void;
  onInvalidPhoto: (message: string) => void;
}

export function FoodLabelPhotoActions({
  children, showPhotos = true, disabled, hasPhoto = false, primaryCamera = false, uploadLabel, onOpenPicker, onPhoto, onInvalidPhoto,
}: FoodLabelPhotoActionsProps) {
  const cameraInput = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);

  function choosePhoto(event: ChangeEvent<HTMLInputElement>) {
    const photo = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!photo) return;
    if (!isFoodLabelPhoto(photo)) {
      onInvalidPhoto('Elige una imagen de hasta 20 MB en JPG, PNG, WebP, BMP, AVIF o HEIC.');
      return;
    }
    onPhoto(photo);
  }

  return <div className="food-label-photo-actions">
    {children}
    {showPhotos && <>
      <button type="button" className={primaryCamera ? 'btn btn-primary' : 'btn btn-ghost'} disabled={disabled}
        onClick={() => { onOpenPicker?.(); cameraInput.current?.click(); }}>{hasPhoto ? 'Tomar otra foto' : 'Tomar foto'}</button>
      <button type="button" className="btn btn-ghost" disabled={disabled}
        onClick={() => { onOpenPicker?.(); imageInput.current?.click(); }}>{uploadLabel}</button>
      <input hidden ref={cameraInput} type="file" accept="image/*" capture="environment"
        aria-label="Foto de la tabla nutricional" onChange={choosePhoto} disabled={disabled} />
      <input hidden ref={imageInput} type="file" accept="image/*"
        aria-label="Imagen de la tabla nutricional" onChange={choosePhoto} disabled={disabled} />
    </>}
  </div>;
}
