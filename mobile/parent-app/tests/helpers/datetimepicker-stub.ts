/**
 * @react-native-community/datetimepicker stand-in: nothing to schedule in a
 * node test; the picker renders as a plain host node.
 */
import { makeStubComponent } from './react-native-stub';

export const DateTimePickerAndroid = {
  open: (_params: unknown) => {},
};

const RNDateTimePicker = makeStubComponent('DateTimePicker');

export default RNDateTimePicker;
export { RNDateTimePicker };
