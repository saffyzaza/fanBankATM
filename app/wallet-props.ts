import type { AuthContext, WalletData, WalletOperation } from "@/lib/wallet";

export type WalletAppProps = {
  context: AuthContext;
  data: WalletData;
  mutate: (operation: WalletOperation) => Promise<boolean>;
  authAction: (action: "logout" | "logoutAll" | "changePin", details?: Record<string, unknown>) => Promise<boolean>;
  notify: (message: string, undo?: WalletOperation) => void;
  refresh: () => Promise<void>;
};
