import { useState } from "react";

import { Button, useUI } from "@crosstive/ui";

export default function DeleteDraftButton() {
  const { alertDialog } = useUI();
  const [deleted, setDeleted] = useState(false);

  const confirmDelete = () => {
    alertDialog.open({
      title: "Delete this draft?",
      body: "The draft is removed from all your devices. This cannot be undone.",
      showCloseButton: false,
      actions: [
        <Button
          color="light"
          key="cancel"
          onPress={() => alertDialog.close()}
          text="Keep draft"
        />,
        <Button
          color="danger"
          key="delete"
          onPress={() => {
            setDeleted(true);
            alertDialog.close();
          }}
          text="Delete draft"
        />,
      ],
    });
  };

  return (
    <Button
      color="danger"
      disabled={deleted}
      onPress={confirmDelete}
      text={deleted ? "Draft deleted" : "Delete draft"}
      type="outlined"
    />
  );
}
