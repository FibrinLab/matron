import { Window } from "../../../reception/src/components/window.tsx";

export default function NotFound() {
  return (
    <main className="ward">
      <Window title="404 - Wrong ward">
        <p>
          There&apos;s no such bed. <a href="/">Go back to the front desk</a> and try to look less lost.
        </p>
      </Window>
    </main>
  );
}
