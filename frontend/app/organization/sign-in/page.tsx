import AuthForm from "../auth-form";

export const metadata = {
  title: "Sign in | Shadow Byte AI",
  description: "Shadow Byte AI organization access preview.",
};

export default function Page() {
  return <AuthForm signUp={false} />;
}
