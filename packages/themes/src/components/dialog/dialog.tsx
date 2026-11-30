import type { ComponentPropsWithoutRef } from "react";
import { XIcon } from "../../icons";
import { cx, mergeClassName } from "../../utils";
import { Button } from "../button/button";
import styles from "./dialog.module.css";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";

/**
 * Dialog root (renders no element). Re-exported from Base UI.
 *
 * ```tsx
 * <Dialog>
 *   <DialogTrigger render={<Button />}>Edit</DialogTrigger>
 *   <DialogContent>
 *     <DialogTitle>Edit profile</DialogTitle>
 *     <DialogDescription>Changes are saved immediately.</DialogDescription>
 *     <DialogFooter>
 *       <DialogClose render={<Button variant="ghost" />}>Cancel</DialogClose>
 *       <Button variant="primary">Save</Button>
 *     </DialogFooter>
 *   </DialogContent>
 * </Dialog>
 * ```
 */
export const Dialog = BaseDialog.Root;
export type DialogProps = BaseDialog.Root.Props;

/** Unstyled trigger. Compose with Button via `render={<Button />}`. */
export const DialogTrigger = BaseDialog.Trigger;

/** Unstyled close. Compose with Button via `render={<Button />}`. */
export const DialogClose = BaseDialog.Close;

export interface DialogContentProps extends BaseDialog.Popup.Props {
	/** @default "md" */
	size?: "sm" | "md" | "lg";
	/** Render an "×" close button in the corner. @default true */
	showClose?: boolean;
	closeLabel?: string;
	portalProps?: BaseDialog.Portal.Props;
	backdropClassName?: string;
}

/** Portal + Backdrop + Viewport + Popup. */
export function DialogContent({
	className,
	children,
	size = "md",
	showClose = true,
	closeLabel = "Close",
	portalProps,
	backdropClassName,
	...props
}: DialogContentProps) {
	return (
		<BaseDialog.Portal {...portalProps}>
			<BaseDialog.Backdrop className={cx(styles.backdrop, backdropClassName)} />
			<BaseDialog.Viewport className={styles.viewport}>
				<BaseDialog.Popup
					className={mergeClassName(
						className,
						styles.popup,
						size !== "md" && styles[size],
						showClose && styles.hasClose,
					)}
					{...props}
				>
					{children}
					{showClose && (
						<BaseDialog.Close
							className={styles.closeX}
							aria-label={closeLabel}
							render={<Button variant="ghost" size="sm" iconOnly />}
						>
							<XIcon />
						</BaseDialog.Close>
					)}
				</BaseDialog.Popup>
			</BaseDialog.Viewport>
		</BaseDialog.Portal>
	);
}

export function DialogTitle({ className, ...props }: BaseDialog.Title.Props) {
	return (
		<BaseDialog.Title className={mergeClassName(className, styles.title)} {...props} />
	);
}

export function DialogDescription({ className, ...props }: BaseDialog.Description.Props) {
	return (
		<BaseDialog.Description
			className={mergeClassName(className, styles.description)}
			{...props}
		/>
	);
}

export function DialogFooter({ className, ...props }: ComponentPropsWithoutRef<"div">) {
	return <div className={cx(styles.footer, className)} {...props} />;
}
