-- D-074: frecuencias de visita de calendario fijo. Solo agrega valores; los 4 existentes no cambian.
ALTER TYPE public.frecuencia_visita ADD VALUE IF NOT EXISTS 'cada_2_semanas';
ALTER TYPE public.frecuencia_visita ADD VALUE IF NOT EXISTS 'cada_3_semanas';
