import { useEffect, useState } from "react";
import { FlatList, Keyboard, StyleSheet, View } from "react-native";

import { Sqlite, SqliteError } from "@crosstive/sqlite";

import {
  Button,
  Card,
  content,
  Empty,
  Field,
  IconButton,
  Label,
  Progress,
  Segmented,
  useColors,
} from "../ui";

const DATABASE = "expenses";
const KINDS = ["Food", "Travel", "Home"] as const;
type Kind = (typeof KINDS)[number];

/** Each step runs once on a device. Add new ones at the end. */
const STEPS = [
  `CREATE TABLE expenses (
     id INTEGER PRIMARY KEY,
     what TEXT NOT NULL,
     cents INTEGER NOT NULL CHECK (cents > 0),
     kind TEXT NOT NULL
   )`,
  "CREATE INDEX expenses_kind ON expenses (kind)",
];

interface Expense {
  id: number;
  what: string;
  cents: number;
  kind: Kind;
}

interface Total {
  kind: Kind;
  cents: number;
}

/** Some keypads have a comma instead of a point. */
const centsOf = (price: string) =>
  Math.round(Number(price.replace(",", ".")) * 100);

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

const readExpenses = () =>
  Sqlite.query<Expense>(DATABASE, "SELECT * FROM expenses ORDER BY id DESC");

/** SQLite adds up, so the app does not have to. */
const readTotals = () =>
  Sqlite.query<Total>(
    DATABASE,
    "SELECT kind, SUM(cents) AS cents FROM expenses GROUP BY kind ORDER BY 2 DESC",
  );

/** What you spent, by kind, in a database that is there after a restart. */
export function Expenses() {
  const colors = useColors();
  const [expenses, setExpenses] = useState<Expense[] | null>(null);
  const [totals, setTotals] = useState<Total[]>([]);
  const [what, setWhat] = useState("");
  const [price, setPrice] = useState("");
  const [kind, setKind] = useState<Kind>("Food");
  const [message, setMessage] = useState<string | null>(null);

  /** Runs one change, then shows the database as it is now. */
  const change = async (action: () => Promise<unknown>) => {
    try {
      await action();
      setExpenses(await readExpenses());
      setTotals(await readTotals());
      setMessage(null);
    } catch (error) {
      if (!(error instanceof SqliteError)) {
        throw error;
      }
      setMessage(
        error.code === "constraint"
          ? "A price is more than zero."
          : error.message,
      );
    }
  };

  useEffect(() => {
    change(() => Sqlite.migrate(DATABASE, STEPS));
  }, []);

  const add = () =>
    change(async () => {
      await Sqlite.run(
        DATABASE,
        "INSERT INTO expenses (what, cents, kind) VALUES (?, ?, ?)",
        [what.trim(), centsOf(price), kind],
      );
      setWhat("");
      setPrice("");
      Keyboard.dismiss();
    });

  const remove = (id: number) =>
    change(() =>
      Sqlite.run(DATABASE, "DELETE FROM expenses WHERE id = ?", [id]),
    );

  const sum = totals.reduce((all, total) => all + total.cents, 0);
  const ready =
    what.trim() !== "" &&
    price.trim() !== "" &&
    Number.isFinite(centsOf(price));
  return (
    <FlatList
      contentContainerStyle={content}
      data={expenses ?? []}
      keyExtractor={(expense) => String(expense.id)}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={
        <View style={styles.header}>
          {sum > 0 && (
            <Card>
              <Label kind="display">{money(sum)}</Label>
              {totals.map((total) => (
                <View key={total.kind} style={styles.total}>
                  <View style={styles.line}>
                    <Label>{total.kind}</Label>
                    <Label color={colors.muted}>{money(total.cents)}</Label>
                  </View>
                  <Progress value={total.cents / sum} color={colors.green} />
                </View>
              ))}
            </Card>
          )}
          <Card>
            <Segmented options={KINDS} value={kind} onChange={setKind} />
            <View style={styles.line}>
              <Field
                value={what}
                onChangeText={setWhat}
                placeholder="What for"
                style={styles.what}
              />
              <Field
                value={price}
                onChangeText={setPrice}
                placeholder="0.00"
                keyboardType="decimal-pad"
                style={styles.price}
              />
            </View>
            <Button icon="plus" title="Add" onPress={add} disabled={!ready} />
            {message !== null && <Label color={colors.red}>{message}</Label>}
          </Card>
        </View>
      }
      ListEmptyComponent={
        expenses === null ? undefined : (
          <Empty
            icon="receipt"
            color={colors.green}
            title="Nothing spent so far"
          >
            Add what you paid for, and see where the money goes.
          </Empty>
        )
      }
      renderItem={({ item }) => (
        <Card style={styles.expense}>
          <View style={styles.what}>
            <Label kind="title">{item.what}</Label>
            <Label kind="muted">{item.kind}</Label>
          </View>
          <Label>{money(item.cents)}</Label>
          <IconButton
            icon="trash"
            label={`Delete ${item.what}`}
            color={colors.red}
            onPress={() => remove(item.id)}
          />
        </Card>
      )}
    />
  );
}

const styles = StyleSheet.create({
  header: { gap: 14 },
  total: { gap: 6 },
  line: { flexDirection: "row", justifyContent: "space-between", gap: 10 },
  what: { flex: 1, minWidth: 0 },
  price: { width: 110 },
  expense: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
  },
});
