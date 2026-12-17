import { renderBrandIcon } from "./_icons/render-brand-icon";

export const size = { width: 128, height: 128 };
export const contentType = "image/png";

export default function Icon() {
  return renderBrandIcon(size);
}
