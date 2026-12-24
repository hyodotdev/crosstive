import {
  Image,
  type ImageSourcePropType,
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
} from "react-native";

/** The size every sign-in button shares, so none stands out. */
export const SIGN_IN_BUTTON = { height: 48, borderRadius: 12 };

interface Brand {
  title: string;
  logo: ImageSourcePropType;
  /** Width and height of the logo. */
  logoSize: number;
  background: string;
  ink: string;
  outline?: string;
}

function BrandButton({
  brand,
  onPress,
}: {
  brand: Brand;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: brand.background, opacity: pressed ? 0.75 : 1 },
        brand.outline !== undefined && {
          borderWidth: 1,
          borderColor: brand.outline,
        },
      ]}
    >
      <Image
        source={brand.logo}
        style={{ width: brand.logoSize, height: brand.logoSize }}
      />
      <Text style={[styles.title, { color: brand.ink }]}>{brand.title}</Text>
    </Pressable>
  );
}

/** https://developers.google.com/identity/branding-guidelines */
export function GoogleButton({ onPress }: { onPress: () => void }) {
  const dark = useColorScheme() === "dark";
  return (
    <BrandButton
      brand={{
        title: "Continue with Google",
        logo: require("../assets/brand/google.png"),
        logoSize: 18,
        background: dark ? "#131314" : "#FFFFFF",
        ink: dark ? "#E3E3E3" : "#1F1F1F",
        outline: dark ? "#8E918F" : "#747775",
      }}
      onPress={onPress}
    />
  );
}

/** https://developers.kakao.com/docs/latest/en/kakaologin/design-guide */
export function KakaoButton({ onPress }: { onPress: () => void }) {
  return (
    <BrandButton
      brand={{
        title: "Login with Kakao",
        logo: require("../assets/brand/kakao.png"),
        logoSize: 15,
        background: "#FEE500",
        ink: "#191919",
      }}
      onPress={onPress}
    />
  );
}

/** https://developers.naver.com/docs/login/bi/bi.md */
export function NaverButton({ onPress }: { onPress: () => void }) {
  return (
    <BrandButton
      brand={{
        title: "Sign in with NAVER",
        logo: require("../assets/brand/naver.png"),
        logoSize: 15,
        background: "#03C75A",
        ink: "#FFFFFF",
      }}
      onPress={onPress}
    />
  );
}

const styles = StyleSheet.create({
  button: {
    ...SIGN_IN_BUTTON,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    paddingHorizontal: 16,
  },
  title: { fontSize: 16, fontWeight: "500" },
});
