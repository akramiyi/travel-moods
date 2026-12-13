import xmlrpc.client


def run_rpc_client():

    SERVER_URL = "http://127.0.0.1:8500/RPC2"

    print(
        f"[RPC CLIENT] Connecting to Remote Service Endpoint: "
        f"{SERVER_URL}"
    )

    # Create proxy for remote server
    proxy = xmlrpc.client.ServerProxy(SERVER_URL)

    try:

        # -----------------------------------------
        # Remote Procedure 1: Factorial
        # -----------------------------------------

        target_number = 6

        print(
            f"\n[Client Action] Executing remote function "
            f"'compute.factorial({target_number})'..."
        )

        factorial_response = proxy.compute.factorial(
            target_number
        )

        print(
            f"[Client Outcome] Server returned result -> "
            f"{factorial_response}"
        )

        # -----------------------------------------
        # Remote Procedure 2: Health Check
        # -----------------------------------------

        cluster_state = {
            "VirtualNode_01": "Online",
            "VirtualNode_02": "Offline",
            "VirtualNode_03": "Online",
            "VirtualNode_04": "Offline"
        }

        print(
            "\n[Client Action] Executing remote function "
            "'system.health_check(cluster_state)'..."
        )

        health_response = proxy.system.health_check(
            cluster_state
        )

        print(
            "[Client Outcome] Server returned complex data "
            "structure:"
        )

        print(
            f" -> Active Alert: "
            f"{health_response['active_alert']}"
        )

        print(
            f" -> Offline Node Count: "
            f"{health_response['offline_count']}"
        )

        print(
            f" -> Flagged Identities: "
            f"{health_response['flagged_nodes']}"
        )

    except ConnectionRefusedError:

        print(
            "\n[RPC Client Error] Could not connect to the "
            "remote host. Is rpc_server.py running?"
        )

    except Exception as e:

        print(
            f"\n[Execution Error] RPC Exception encountered: {e}"
        )


if __name__ == "__main__":
    run_rpc_client()