import { Alert } from "react-native";

export const saveFailedAlert = (e: Error) =>
  Alert.alert("That couldn't be saved", `Try again. If it keeps failing, close the app and open it again.\n\n${e.message}`);
