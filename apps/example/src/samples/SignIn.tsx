import { type ComponentType, useState } from "react";
import { Platform } from "react-native";

import {
  AppleAuthentication,
  AppleAuthenticationError,
  AppleButton,
} from "@crosstive/apple-authentication";
import { GoogleSignIn, GoogleSignInError } from "@crosstive/google-sign-in";
import { KakaoLogin, KakaoLoginError } from "@crosstive/kakao-login";
import { NaverLogin, NaverLoginError } from "@crosstive/naver-login";

import { GoogleButton, NaverButton, SIGN_IN_BUTTON } from "../signInButtons";
import { Button, Card, Empty, Label, Row, Screen, useColors } from "../ui";

interface Person {
  name: string | null;
  email: string | null;
}

interface Provider {
  name: string;
  /** The button its brand rules ask for, except Kakao's. */
  SignInButton: ComponentType<{ onPress: () => void }>;
  /** Who signed in, or `null` when the user closed the screen. */
  signIn: () => Promise<Person | null>;
  signOut: () => Promise<void>;
}

const APPLE: Provider = {
  name: "Apple",
  // The system draws this one.
  SignInButton: ({ onPress }) => (
    <AppleButton
      title="continue"
      cornerRadius={SIGN_IN_BUTTON.borderRadius}
      style={SIGN_IN_BUTTON}
      onPressed={onPress}
    />
  ),
  signIn: async () => {
    const credential = await AppleAuthentication.signIn();
    // Apple sends the name and email only the first time.
    return (
      credential && { name: credential.givenName, email: credential.email }
    );
  },
  // Apple keeps no session in the app.
  signOut: async () => {},
};

const PROVIDERS: Provider[] = [
  ...(Platform.OS === "ios" ? [APPLE] : []),
  {
    name: "Google",
    SignInButton: GoogleButton,
    signIn: () => GoogleSignIn.signIn(),
    signOut: () => GoogleSignIn.signOut(),
  },
  {
    name: "Kakao",
    // Plain: Kakao's rules ask for its symbol, which this app does not have.
    SignInButton: ({ onPress }) => (
      <Button quiet title="Login with Kakao" onPress={onPress} />
    ),
    signIn: async () => {
      const token = await KakaoLogin.signIn();
      if (token === null) {
        return null;
      }
      const { nickname, email } = await KakaoLogin.profile();
      return { name: nickname, email };
    },
    signOut: () => KakaoLogin.signOut(),
  },
  {
    name: "Naver",
    SignInButton: NaverButton,
    signIn: async () => {
      const token = await NaverLogin.signIn();
      return token && NaverLogin.profile();
    },
    signOut: () => NaverLogin.signOut(),
  },
];

/** What a provider's error means to the person who reads it. */
function explain(provider: Provider, error: unknown): string {
  if (
    !(error instanceof AppleAuthenticationError) &&
    !(error instanceof GoogleSignInError) &&
    !(error instanceof KakaoLoginError) &&
    !(error instanceof NaverLoginError)
  ) {
    throw error;
  }
  switch (error.code) {
    case "not-configured":
      return `This app has no key for ${provider.name}.`;
    case "busy":
      return "A sign-in is already open.";
    case "unavailable":
      return "This device has no Google Play services, or no Google account.";
    case "network":
      return "There is no connection.";
    case "not-signed-in":
      return `${provider.name} no longer knows this sign-in. Sign in again.`;
    case "failed":
      return `${provider.name} refused: ${error.message}`;
  }
}

/** Signs in with one of four providers and shows who that is. */
export function SignIn() {
  const colors = useColors();
  const [signedIn, setSignedIn] = useState<{
    provider: Provider;
    person: Person;
  } | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const signIn = async (provider: Provider) => {
    setMessage(null);
    try {
      const person = await provider.signIn();
      if (person === null) {
        setMessage(`You closed ${provider.name}'s page.`);
      } else {
        setSignedIn({ provider, person });
      }
    } catch (error) {
      setMessage(explain(provider, error));
    }
  };

  const signOut = async ({ provider }: { provider: Provider }) => {
    try {
      await provider.signOut();
      setSignedIn(null);
    } catch (error) {
      setMessage(explain(provider, error));
    }
  };

  return (
    <Screen>
      {signedIn === null ? (
        <>
          <Empty icon="key" color={colors.violet} title="Who are you?">
            {message ?? "Choose where you have an account."}
          </Empty>
          {PROVIDERS.map((provider) => (
            <provider.SignInButton
              key={provider.name}
              onPress={() => signIn(provider)}
            />
          ))}
        </>
      ) : (
        <Card>
          <Label kind="heading">{signedIn.person.name ?? "Signed in"}</Label>
          <Row label="With" value={signedIn.provider.name} />
          {signedIn.person.email !== null && (
            <Row label="Email" value={signedIn.person.email} />
          )}
          {message !== null && <Label kind="muted">{message}</Label>}
          <Button quiet title="Sign out" onPress={() => signOut(signedIn)} />
        </Card>
      )}
      <Card>
        <Label kind="title">This example has placeholder keys</Label>
        <Label kind="muted">
          Google, Kakao, and Naver open and then say they do not know the app.
          Put your own keys in crosstive.json, build again, and the same code
          signs you in. Apple needs no key.
        </Label>
      </Card>
    </Screen>
  );
}
