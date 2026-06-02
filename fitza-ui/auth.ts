import NextAuth, { type Session } from "next-auth";
import type { JWT } from "next-auth/jwt";
import Credentials from "next-auth/providers/credentials";

export const { handlers, auth, signIn, signOut } = NextAuth({
  secret: process.env.AUTH_SECRET ?? "dev-secret-change-in-production",
  trustHost: true,
  providers: [
    Credentials({
      credentials: {
        username: { label: "Username" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials: Partial<Record<"username" | "password", unknown>>) {
        if (
          credentials.username === (process.env.AUTH_USERNAME || "fitzaai") &&
          credentials.password === (process.env.AUTH_PASSWORD || "fitzaai")
        ) {
          return { id: "fitza-shared", name: "Fitza AI", email: "team@fitza.ai" };
        }
        return null;
      },
    }),
  ],
  session: { strategy: "jwt" },
  pages: {
    signIn: "/login",
  },
  callbacks: {
    session({ session, token }: { session: Session; token: JWT }) {
      if (session.user) session.user.id = (token.sub as string) ?? "fitza-shared";
      return session;
    },
  },
});
