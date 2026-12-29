import { useEffect, useState } from "react";

import {
  LocalDiscovery,
  LocalDiscoveryError,
  type Service,
} from "@crosstive/local-discovery";

import {
  Button,
  Card,
  Empty,
  Label,
  Row,
  Screen,
  Segmented,
  useColors,
} from "../ui";

const KINDS = {
  "_ipp._tcp": "Printers",
  "_airplay._tcp": "AirPlay",
  "_googlecast._tcp": "Cast",
} as const;
type Kind = keyof typeof KINDS;
const TYPES = Object.keys(KINDS) as Kind[];

/** The services of a type, as they come and go while the screen is open. */
function useServices(type: Kind) {
  const [services, setServices] = useState<Service[]>([]);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    setServices([]);
    setProblem(null);
    const others = (all: Service[], one: Service) =>
      all.filter(({ name }) => name !== one.name);
    const found = LocalDiscovery.onFound((one) => {
      if (one.serviceType === type) {
        setServices((all) => [...others(all, one), one]);
      }
    });
    const lost = LocalDiscovery.onLost((one) => {
      if (one.serviceType === type) {
        setServices((all) => others(all, one));
      }
    });
    LocalDiscovery.startSearch(type).catch((error: unknown) => {
      setProblem(
        error instanceof LocalDiscoveryError &&
          error.code === "permission-denied"
          ? "Allow the local network in Settings to look around."
          : String(error),
      );
    });
    return () => {
      found.remove();
      lost.remove();
      LocalDiscovery.stopSearch(type);
    };
  }, [type]);

  return { services, problem };
}

/** One device, and where it is once asked. */
function Device({ service }: { service: Service }) {
  const [place, setPlace] = useState<string | null>(null);
  const ask = async () => {
    try {
      const { host, port } = await LocalDiscovery.resolve(service);
      setPlace(`${host}, port ${port}`);
    } catch (error) {
      if (!(error instanceof LocalDiscoveryError)) {
        throw error;
      }
      setPlace("It does not answer");
    }
  };
  return (
    <Card>
      <Label kind="title">{service.name}</Label>
      {place === null ? (
        <Button quiet title="Where is it?" onPress={ask} />
      ) : (
        <Row label="Address" value={place} />
      )}
    </Card>
  );
}

/** Lists the printers and players on the same network. */
export function OnThisWifi() {
  const colors = useColors();
  const [type, setType] = useState<Kind>("_ipp._tcp");
  const { services, problem } = useServices(type);
  return (
    <Screen>
      <Segmented
        options={TYPES}
        value={type}
        labelOf={(option) => KINDS[option]}
        onChange={setType}
      />
      {services.map((service) => (
        <Device key={service.name} service={service} />
      ))}
      {services.length === 0 && (
        <Empty icon="wifi" color={colors.blue} title="Nobody yet">
          {problem ?? "Devices on the same Wi-Fi show up here by themselves."}
        </Empty>
      )}
    </Screen>
  );
}
