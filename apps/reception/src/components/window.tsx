import type { ReactNode } from "react";

/** A window, as they were in 1995. */
export function Window({
  title, id, heading = true, className = "", scrolls = false, children,
}: { title: string; id?: string; heading?: boolean; className?: string; scrolls?: boolean; children: ReactNode }) {
  const Title = heading ? "h2" : "p";
  return (
    <section id={id} className={`window ${className}`} aria-label={title}>
      <header className="title-bar">
        <Title>{title}</Title>
        <span className="title-buttons" aria-hidden="true">
          <i>_</i>
          <i>□</i>
          <i>×</i>
        </span>
      </header>
      {/* Something that scrolls has to be reachable by keyboard. */}
      <div className="window-body" {...(scrolls ? { tabIndex: 0, role: "group", "aria-label": title } : {})}>
        {children}
      </div>
    </section>
  );
}
