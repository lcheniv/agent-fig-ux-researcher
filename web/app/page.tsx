/** Root route — the product lives at /research (landing) and /app (dashboard). */
import { redirect } from "next/navigation";

export default function Home(): never {
  redirect("/research");
}
