import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { optimistic } from "@/lib/optimistic";

const KEY = ["leads"];
type Leads = { id: string; status: string }[];
const setStatus = (status: string) => (l: Leads) => l.map((x) => ({ ...x, status }));

function client() {
  const qc = new QueryClient();
  qc.setQueryData<Leads>(KEY, [{ id: "a", status: "new" }]);
  return qc;
}

describe("optimistic", () => {
  it("shows the change before the save finishes", async () => {
    const qc = client();
    let finish!: () => void;
    const pending = optimistic<Leads>(
      qc,
      KEY,
      setStatus("closed"),
      () => new Promise<void>((r) => (finish = r)),
    );
    await vi.waitFor(() => expect(qc.getQueryData<Leads>(KEY)?.[0]?.status).toBe("closed"));
    expect(finish).toBeTypeOf("function"); // the save is still running
    finish();
    await pending;
  });

  it("puts the old value back when the save fails", async () => {
    const qc = client();
    await expect(
      optimistic<Leads>(qc, KEY, setStatus("closed"), async () => {
        throw new Error("offline");
      }),
    ).rejects.toThrow("offline");
    expect(qc.getQueryData<Leads>(KEY)?.[0]?.status).toBe("new");
  });

  it("marks the list for a refresh from the server afterwards", async () => {
    const qc = client();
    await optimistic<Leads>(qc, KEY, setStatus("closed"), async () => {});
    expect(qc.getQueryState(KEY)?.isInvalidated).toBe(true);
  });
});
