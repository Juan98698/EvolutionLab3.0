type Role = 'admin' | 'entrenador' | 'cliente';
type Modality = 'remoto' | 'presencial';
type Sex = 'masculino' | 'femenino';

type Credentials = {
  nombre: string;
  email: string;
  password: string;
};

export type StaffUserRequest = Credentials & (
  | {
      kind: 'admin';
      rol: Role;
      vigencia_dias: number;
      objetivo?: string;
      entrenador_id?: string;
      whatsapp?: string;
      instagram?: string;
    }
  | { kind: 'athlete'; objetivo: string; modalidad: Modality; sexo: Sex }
);

export type StaffUserConfirmation = 'not_required' | 'requested' | 'pending';
