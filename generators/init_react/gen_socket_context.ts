/**
 * Writes the Phoenix socket React context with usePhoenixSocket and PhoenixSocketProvider.
 *
 * @module generators/init_react/gen_socket_context
 * @example
 * ```ts
 * import { gen_socket_context } from "@/generators/init_react/gen_socket_context";
 * gen_socket_context(appData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { AppData } from "../../readers/get_app_data";

const gen_socket_context = async ({ LibDir, AppNameSnake: _AppNameSnake }: AppData) => {
  const dir = join(LibDir, `lib/typescript/utils`),
    filename = "PhoenixSocketContext.tsx",
    content = `/**
 * React context that opens one Phoenix socket for the UI and hands it to components.
 *
 * @module utils/PhoenixSocketContext
 * @example
 * \`\`\`tsx
 * import { PhoenixSocketProvider, usePhoenixSocket } from "@utils/PhoenixSocketContext";
 * <PhoenixSocketProvider><App /></PhoenixSocketProvider>;
 * const { socket } = usePhoenixSocket();
 * \`\`\`
 */
import { createContext, useContext, useEffect, useState } from "react";
import { Socket } from "phoenix";
import { readAccountId } from "./storedAccount";

const SOCKET_URL = (import.meta as any).env["VITE_UI_SOCKET_URL"] || "ws://localhost:4000/socket";

export type PhoenixSocketContextType = {
  socket: Socket | null;
  connected: boolean;
};

const PhoenixSocketContext = createContext<PhoenixSocketContextType>({
  socket: null,
  connected: false,
});

/** Read on every connect, so a reconnect follows the current account */
const accountParams = () => {
  const account_id = readAccountId();
  return account_id ? { account_id } : {};
};

export const usePhoenixSocket = () => useContext(PhoenixSocketContext);

export type Props = {
  children: React.ReactNode;
};

export const PhoenixSocketProvider = ({ children }: Props) => {
  const [connected, setConnected] = useState(false),
    [socket, setSocket] = useState<Socket | null>(null);

  useEffect(() => {
    const socketInstance = new Socket(SOCKET_URL, { params: accountParams });

    socketInstance.connect();
    setSocket(socketInstance);

    socketInstance.onOpen(() => setConnected(true));
    socketInstance.onClose(() => setConnected(false));
    socketInstance.onError(() => setConnected(false));

    return () => {
      socketInstance.disconnect();
    };
  }, []);

  return (
    <PhoenixSocketContext.Provider value={{ socket, connected }}>
      {children}
    </PhoenixSocketContext.Provider>
  );
};`;

  return generateFile({ filename, dir, content }, "gen_socket_context");
};
export { gen_socket_context };
