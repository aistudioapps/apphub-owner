import { Nav } from "@/components/Nav";

/** Shown at once while the numbers load, so a click never looks dead. */
export default function Loading() {
  return (
    <>
      <Nav />
      <main aria-busy="true" aria-label="Loading">
        <div className="sk" style={{ width: 260, height: 28 }} />
        <div className="sk" style={{ width: 420, height: 14, margin: "10px 0 18px" }} />
        <div className="sk" style={{ height: 150, marginBottom: 16 }} />
        <div className="sk" style={{ height: 120, marginBottom: 16 }} />
        <div className="sk" style={{ height: 260 }} />
      </main>
    </>
  );
}
