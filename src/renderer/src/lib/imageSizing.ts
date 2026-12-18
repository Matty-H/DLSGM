/**
 * Taille d'affichage des images dans la visionneuse : toutes tiennent dans
 * la boîte de taille moyenne (largeur et hauteur moyennes des images
 * connues). Une très grande image ne remplit donc pas l'écran, une petite
 * n'est pas minuscule à côté, et — contrairement à un plafond calé sur la
 * plus petite — une seule petite image ne rend pas toutes les autres
 * minuscules. Le tout est ramené dans la fenêtre (`viewport`).
 */
export interface Size {
  w: number;
  h: number;
}

export function standardSize(
  image: Size | undefined,
  all: Size[],
  viewport: Size = { w: Infinity, h: Infinity }
): { width: number; height: number } | null {
  if (!image || image.w <= 0 || image.h <= 0 || all.length === 0) return null;
  const boxW = Math.min(all.reduce((sum, s) => sum + s.w, 0) / all.length, viewport.w);
  const boxH = Math.min(all.reduce((sum, s) => sum + s.h, 0) / all.length, viewport.h);
  const scale = Math.min(boxW / image.w, boxH / image.h);
  return { width: Math.round(image.w * scale), height: Math.round(image.h * scale) };
}
