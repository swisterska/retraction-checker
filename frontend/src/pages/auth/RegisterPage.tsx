import { AuthPage } from "./AuthPage";
import type { AuthPageProps } from "./AuthPage";

export function RegisterPage(props: AuthPageProps) {
  return <AuthPage {...props} mode="register" />;
}
