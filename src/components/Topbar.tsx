import type { MouseEvent } from "react";
import { hashForPage, type Page } from "../page";
import type { SaveStatus } from "../storage/useLibrarySync";

type Props = {
  page: Page;
  save?: SaveStatus;
};

const links: { page: Page; label: string }[] = [
  { page: "browse", label: "さがす" },
  { page: "watch", label: "再生" },
  { page: "library", label: "編集" },
];

/** Moves focus to <main>. The app uses hash routing, so following the link's own `#main` would switch pages. */
function skipToMain(event: MouseEvent<HTMLAnchorElement>) {
  event.preventDefault();
  document.getElementById("main")?.focus();
}

export function Topbar({ page, save }: Props) {
  return (
    <header className="topbar">
      <a className="skip-link" href="#main" onClick={skipToMain}>
        本文へ移動
      </a>
      <a className="wordmark" href="#/" aria-label="PrinceTube">
        <span className="mark" aria-hidden="true">
          <svg viewBox="0 0 30 20" width="36" height="24">
            <rect width="30" height="20" rx="5.5" />
            <path d="M12.2 5.1v9.8L22.2 10z" />
          </svg>
        </span>
        <span className="wordmark-text">
          Prince<span>Tube</span>
        </span>
      </a>
      <nav className="page-nav" aria-label="ページ">
        {links.map((link) => (
          <a key={link.page} href={hashForPage(link.page)} aria-current={page === link.page ? "page" : undefined}>
            {link.label}
          </a>
        ))}
      </nav>
      <p className="save-status" role="status" data-state={save?.state ?? "saved"}>
        {save?.message}
      </p>
    </header>
  );
}
