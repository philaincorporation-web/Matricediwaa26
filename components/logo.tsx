import Image from "next/image";
import logo from "@/public/brand/diwaa-logo.png";

export function Logo({ width = 140, preload, className = "" }: { width?: number; preload?: boolean; className?: string }) {
  return (
    <Image
      src={logo}
      alt="DIWAA — DIGIEWOMEN Awards Africa"
      width={width}
      preload={preload}
      className={`h-auto ${className}`}
    />
  );
}
