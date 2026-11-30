interface TemplateDay {
  name: string;
  exercises: { nombre: string; grupoMuscular: string }[];
}

export const ROUTINE_TEMPLATES: Record<string, { title: string; days: TemplateDay[] }> = {
  full_body: {
    title: 'Full Body (3 Días)',
    days: [
      {
        name: 'Día 1: Fuerza & Empuje',
        exercises: [
          { nombre: 'Sentadilla Libre con Barra', grupoMuscular: 'Cuádriceps' },
          { nombre: 'Press de Banca Plano con Barra', grupoMuscular: 'Pecho' },
          { nombre: 'Remo con Barra', grupoMuscular: 'Espalda' },
          { nombre: 'Elevaciones Laterales con Mancuernas', grupoMuscular: 'Hombros' },
          { nombre: 'Curl de Bíceps con Barra', grupoMuscular: 'Bíceps' },
        ],
      },
      {
        name: 'Día 2: Cadena Posterior & Tracción',
        exercises: [
          { nombre: 'Peso Muerto Convencional', grupoMuscular: 'Isquiosurales' },
          { nombre: 'Press Militar con Barra', grupoMuscular: 'Hombros' },
          { nombre: 'Dominadas Pronas (o Jalón al Pecho)', grupoMuscular: 'Espalda' },
          { nombre: 'Prensa de Piernas inclinada', grupoMuscular: 'Cuádriceps' },
          { nombre: 'Copa de Tríceps con Mancuerna', grupoMuscular: 'Tríceps' },
        ],
      },
      {
        name: 'Día 3: Hipertrofia & Accesorios',
        exercises: [
          { nombre: 'Zancadas Dinámicas con Mancuernas', grupoMuscular: 'Cuádriceps' },
          { nombre: 'Press de Banca Inclinado con Mancuernas', grupoMuscular: 'Pecho' },
          { nombre: 'Remo Gironda (Remo Sentado en Polea)', grupoMuscular: 'Espalda' },
          { nombre: 'Elevación de Talones de Pie (Prensa)', grupoMuscular: 'Cuádriceps' },
          { nombre: 'Abdominales de tipo Crunch en Colchoneta', grupoMuscular: 'Abdomen' },
        ],
      },
    ],
  },
  torso_pierna: {
    title: 'Torso / Extremidades (4 Días)',
    days: [
      {
        name: 'Día 1: Torso Enfocado en Empuje',
        exercises: [
          { nombre: 'Press de Banca Plano con Barra', grupoMuscular: 'Pecho' },
          { nombre: 'Remo con Barra Pendlay', grupoMuscular: 'Espalda' },
          { nombre: 'Press Militar con Mancuernas Sentado', grupoMuscular: 'Hombros' },
          { nombre: 'Jalón al Pecho agarre Neutro', grupoMuscular: 'Espalda' },
          { nombre: 'Curl de Bíceps alterno con Mancuernas', grupoMuscular: 'Bíceps' },
          { nombre: 'Extensión de Tríceps en Polea Alta', grupoMuscular: 'Tríceps' },
        ],
      },
      {
        name: 'Día 2: Cuádriceps & Glúteos (Fuerza)',
        exercises: [
          { nombre: 'Sentadilla Libre con Barra', grupoMuscular: 'Cuádriceps' },
          { nombre: 'Peso Muerto Rumano con Mancuernas', grupoMuscular: 'Isquiosurales' },
          { nombre: 'Prensa de Piernas', grupoMuscular: 'Cuádriceps' },
          { nombre: 'Curl de Piernas Acostado en Máquina', grupoMuscular: 'Isquiosurales' },
          { nombre: 'Elevación de Talones Sentado en Máquina', grupoMuscular: 'Cuádriceps' },
          { nombre: 'Plancha Abdominal Estática', grupoMuscular: 'Abdomen' },
        ],
      },
      {
        name: 'Día 3: Torso Enfocado en Tracción',
        exercises: [
          { nombre: 'Dominadas con Peso Corporal', grupoMuscular: 'Espalda' },
          { nombre: 'Press Inclinado con Mancuernas', grupoMuscular: 'Pecho' },
          { nombre: 'Remo con Mancuerna a una mano', grupoMuscular: 'Espalda' },
          { nombre: 'Elevaciones Laterales en Polea baja', grupoMuscular: 'Hombros' },
          { nombre: 'Curl de Bíceps en Banco Scott', grupoMuscular: 'Bíceps' },
          { nombre: 'Press Francés con Barra Z en banco plano', grupoMuscular: 'Tríceps' },
        ],
      },
      {
        name: 'Día 4: Isquiosurales & Pantorrillas (Volumen)',
        exercises: [
          { nombre: 'Peso Muerto Rumano con Barra', grupoMuscular: 'Isquiosurales' },
          { nombre: 'Prensa de Piernas inclinada', grupoMuscular: 'Cuádriceps' },
          { nombre: 'Zancadas Búlgaras con Mancuernas', grupoMuscular: 'Cuádriceps' },
          { nombre: 'Extensiones de Cuádriceps en Máquina', grupoMuscular: 'Cuádriceps' },
          { nombre: 'Elevación de Talones de Pie', grupoMuscular: 'Cuádriceps' },
          { nombre: 'Elevación de Piernas Colgado en barra', grupoMuscular: 'Abdomen' },
        ],
      },
    ],
  },
  push_pull_legs: {
    title: 'Push / Pull / Legs (3 Días)',
    days: [
      {
        name: 'Día 1: Empuje (Push)',
        exercises: [
          { nombre: 'Press de Banca Plano con Barra', grupoMuscular: 'Pecho' },
          { nombre: 'Press Militar con Barra de Pie', grupoMuscular: 'Hombros' },
          { nombre: 'Press Inclinado con Mancuernas', grupoMuscular: 'Pecho' },
          { nombre: 'Elevaciones Laterales con Mancuernas', grupoMuscular: 'Hombros' },
          { nombre: 'Extensión de Tríceps en Polea con Cuerda', grupoMuscular: 'Tríceps' },
        ],
      },
      {
        name: 'Día 2: Tracción (Pull)',
        exercises: [
          { nombre: 'Remo con Barra Prono', grupoMuscular: 'Espalda' },
          { nombre: 'Jalón al Pecho agarre Abierto', grupoMuscular: 'Espalda' },
          { nombre: 'Remo con Mancuerna apoyado en banco', grupoMuscular: 'Espalda' },
          { nombre: 'Curl de Bíceps con Barra Z', grupoMuscular: 'Bíceps' },
          { nombre: 'Curl de Bíceps Martillo con Mancuernas', grupoMuscular: 'Bíceps' },
        ],
      },
      {
        name: 'Día 3: Pierna (Cuádriceps & Femorales)',
        exercises: [
          { nombre: 'Sentadilla Libre con Barra', grupoMuscular: 'Cuádriceps' },
          { nombre: 'Peso Muerto Rumano con Barra', grupoMuscular: 'Isquiosurales' },
          { nombre: 'Prensa de Piernas inclinada', grupoMuscular: 'Cuádriceps' },
          { nombre: 'Curl de Piernas Acostado en Máquina', grupoMuscular: 'Isquiosurales' },
          { nombre: 'Elevación de Talones de Pie (Prensa)', grupoMuscular: 'Cuádriceps' },
        ],
      },
    ],
  },
};
