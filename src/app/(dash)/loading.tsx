import { Nav } from "@/components/Nav";

/** Shown at once while the numbers load, so a click never looks dead. */
export default function Loading() {
  return (
    <>
      <Nav />
      <main aria-busy="true" aria-label="Loading">
        <div className="sk" style={{ width: 260, height: 28 }} />
        <div className="sk" style={{ width: 420, height: 14, margin: "10px 0 18px" }} />
        <div className="grid">
          <div className="sk s7" style={{ height: 190 }} />
          <div className="sk s5" style={{ height: 190 }} />
          <div className="sk" style={{ height: 280 }} />
          <div className="sk s6" style={{ height: 240 }} />
          <div className="sk s6" style={{ height: 240 }} />
        </div>
      </main>
    </>
  );
}
