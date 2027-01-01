/**
 * @format
 */

// Must load first: secure random source for chat encryption (tweetnacl).
import 'react-native-get-random-values';
import { AppRegistry } from 'react-native';
import App from './App';
import { name as appName } from './app.json';

AppRegistry.registerComponent(appName, () => App);
