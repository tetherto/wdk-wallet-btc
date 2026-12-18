/**
 * Thrown when a signer signs none of the inputs of a PSBT.
 */
export class NoInputsSignedError extends WdkError {
    /**
     * Creates a new no inputs signed error.
     *
     * @param {string} message - The error's message.
     * @param {ErrorOptions} [options] - The error's options.
     */
    constructor(message: string, options?: ErrorOptions);
}
import { WdkError } from "@tetherto/wdk-wallet";
