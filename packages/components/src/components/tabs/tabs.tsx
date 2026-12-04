import { mergeClassName } from "../../utils";
import styles from "./tabs.module.css";
import { Tabs as BaseTabs } from "@base-ui/react/tabs";

export function Tabs({ className, ...props }: BaseTabs.Root.Props) {
	return <BaseTabs.Root className={mergeClassName(className, styles.root)} {...props} />;
}

export function TabsList({ className, ...props }: BaseTabs.List.Props) {
	return <BaseTabs.List className={mergeClassName(className, styles.list)} {...props} />;
}

export function Tab({ className, ...props }: BaseTabs.Tab.Props) {
	return <BaseTabs.Tab className={mergeClassName(className, styles.tab)} {...props} />;
}

export function TabsPanel({ className, ...props }: BaseTabs.Panel.Props) {
	return (
		<BaseTabs.Panel className={mergeClassName(className, styles.panel)} {...props} />
	);
}

/** Unstyled animated indicator, for consumers who want a sliding underline instead. */
export const TabsIndicator = BaseTabs.Indicator;
