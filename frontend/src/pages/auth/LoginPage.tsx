import { AuthPage } from "./AuthPage";
import type { AuthPageProps } from "./AuthPage";

export function LoginPage(props: AuthPageProps) {
  return <AuthPage {...props} mode="login" />;
}
