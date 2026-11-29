import { redirect } from "next/navigation";

// The list of cases is the home screen now. Its old address still leads to it.
export default function Cases() {
  redirect("/");
}
