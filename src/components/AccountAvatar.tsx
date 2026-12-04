import React, { useState } from "react";
import { AccountInfo } from "../types/calendar";

interface AccountAvatarProps {
  account?: AccountInfo;
  size?: "xs" | "sm" | "md";
  className?: string;
}

const FALLBACK_COLORS = [
  "bg-sky-500/80 text-white",
  "bg-emerald-500/80 text-white",
  "bg-violet-500/80 text-white",
  "bg-amber-500/80 text-slate-950",
  "bg-rose-500/80 text-white",
];

function colorFor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return FALLBACK_COLORS[Math.abs(hash) % FALLBACK_COLORS.length];
}

const SIZE_CLASSES: Record<"xs" | "sm" | "md", string> = {
  xs: "h-3.5 w-3.5 text-[8px]",
  sm: "h-4 w-4 text-[9px]",
  md: "h-5 w-5 text-[10px]",
};

export const AccountAvatar: React.FC<AccountAvatarProps> = ({
  account,
  size = "sm",
  className = "",
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  if (!account) return null;

  const sizeClass = SIZE_CLASSES[size];
  const label = (account.name || account.email || "?").trim();
  const initial = (label[0] ?? "?").toUpperCase();

  if (account.picture && !imgFailed) {
    return (
      <img
        src={account.picture}
        alt={account.email}
        title={account.email}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${sizeClass} shrink-0 rounded-full object-cover ring-1 ring-white/20 ${className}`}
      />
    );
  }

  return (
    <span
      title={account.email}
      className={`${sizeClass} inline-flex shrink-0 items-center justify-center rounded-full font-bold leading-none ring-1 ring-white/20 ${colorFor(
        account.email
      )} ${className}`}
    >
      {initial}
    </span>
  );
};
