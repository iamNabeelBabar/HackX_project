import Image from "next/image";

export default function Logo() {
  return (
    <Image src="/logo.jpg" alt="" width={32} height={32} className="size-[1.5em] shrink-0 rounded-full" />
  );
}
