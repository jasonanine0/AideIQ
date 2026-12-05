import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useEffect, useState } from "react";
import { Text } from "react-native";
import { ApiError } from "../api/client";
import type { Client } from "../api/types";
import { useSignedIn } from "../auth/session";
import type { Routes } from "../navigation";
import { type } from "../theme";
import { UserRound } from "lucide-react-native";
import { List, Loading, Notice, Row, Screen, Title } from "../ui";

export function NewReportScreen({ navigation }: NativeStackScreenProps<Routes, "NewReport">) {
  const { api, handleAuthError } = useSignedIn();
  const [clients, setClients] = useState<Client[]>();
  const [error, setError] = useState<string>();
  const [creating, setCreating] = useState<string>();

  useEffect(() => {
    api.clients().then(setClients).catch((e) => {
      if (!handleAuthError(e)) setError(e instanceof ApiError ? e.message : "Couldn't load clients.");
    });
  }, [api, handleAuthError]);

  if (!clients && !error) return <Loading />;

  return (
    <Screen>
      <Title sub="Pick the person the incident involved.">Who was involved?</Title>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      {clients?.length === 0 ? <Text style={type.hint}>No clients are set up for your house yet.</Text> : null}
      <List>
        {clients?.map((c, i) => (
          <Row
            key={c.id}
            last={i === clients.length - 1}
            icon={UserRound}
            title={c.initials}
            detail={`ID ${c.agency_client_id}`}
            meta={creating === c.id ? "Starting…" : undefined}
            onPress={async () => {
              if (creating) return;
              setCreating(c.id);
              try {
                const report = await api.create(c.id);
                navigation.replace("Report", { id: report.id });
              } catch (e) {
                if (!handleAuthError(e)) setError(e instanceof ApiError ? e.message : "Couldn't start the report.");
                setCreating(undefined);
              }
            }}
          />
        ))}
      </List>
    </Screen>
  );
}
