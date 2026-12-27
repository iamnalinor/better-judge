import { BrandMark, BrandWordmark } from "@better-judge/ui";

export const Brand = ({ small = false }: { readonly small?: boolean }) => (
  <span
    className={`flex items-center gap-2 leading-none font-bold tracking-[-0.01em] ${small ? "text-[16px]" : "text-[18px]"}`}
  >
    <BrandMark />
    <span>
      <BrandWordmark />
    </span>
  </span>
);
