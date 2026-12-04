use nodaw_plugin_ipc::client::{Answer, Request};
use nodaw_plugin_ipc::control::{Command, Reply};

#[test]
fn envelopes_round_trip_without_colliding_with_command_fields() {
    let line = serde_json::to_string(&Request {
        request: 7,
        command: Command::SetParam { id: 3, value: 0.25 },
    })
    .expect("json");
    let back: Request = serde_json::from_str(&line).expect("parse");

    assert_eq!(
        line,
        r#"{"request":7,"command":"setParam","id":3,"value":0.25}"#
    );
    assert_eq!(
        (back.request, back.command),
        (7, Command::SetParam { id: 3, value: 0.25 })
    );

    let answer: Answer =
        serde_json::from_str(r#"{"request":7,"reply":"error","message":"no"}"#).expect("answer");

    assert_eq!(
        (answer.request, answer.reply),
        (
            7,
            Reply::Error {
                message: "no".into()
            }
        )
    );
}
