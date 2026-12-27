import { BrandMark, BrandWordmark } from "@better-judge/ui";

export const Brand = ({ small = false }: { readonly small?: boolean }) => (
  <span
    className={`gap-2 font-bold flex items-center leading-none tracking-[-0.01em] ${small ? "text-[16px]" : "text-[18px]"}`}
  >
    <BrandMark />
    <span>
      <BrandWordmark />
    </span>
  </span>
);
