import type { ReactNode } from "react";

/** A window, as they were in 1995. */
export function Window({
  title, id, heading = true, className = "", children,
}: { title: string; id?: string; heading?: boolean; className?: string; children: ReactNode }) {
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
      <div className="window-body">{children}</div>
    </section>
  );
}
