import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { z } from "zod";
import Home from "@/app/page";

test("renders starter home page", () => {
  render(<Home />);
  expect(
    screen.getByRole("heading", { level: 1 }),
  ).toBeDefined();
});

test("zod validates basic schema", () => {
  const schema = z.object({ ok: z.boolean() });
  expect(schema.parse({ ok: true })).toEqual({ ok: true });
});
